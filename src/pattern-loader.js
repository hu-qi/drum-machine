/**
 * 曲库加载：按 patterns/index.json 清单逐个 fetch 曲目 JSON。
 *
 * fetch 注入以便测试；网络不可用、直开本地文件或 JSON 损坏时回落到内置常量，
 * 保证页面仍可打开、测试不依赖网络。
 */

import { validatePattern } from './pattern-library.js';

export const DEFAULT_INDEX_URL = './patterns/index.json';
export const DEFAULT_PATTERN_BASE = './patterns/';

/** 内置回落曲目（与 patterns/*.json 保持一致）。 */
export const BUILTIN_PATTERNS = [
  {
    version: 1,
    id: 'dongfanghong',
    name: '东方红',
    description: '进行曲式四拍重音，稳健庄重',
    bpm: 120,
    steps: 16,
    tracks: {
      kick: [0, 4, 8, 12],
      snare: [4, 12],
      hat: [0, 2, 4, 6, 8, 10, 12, 14],
    },
  },
  {
    version: 1,
    id: 'liushui',
    name: '流水',
    description: '连续踩镲如流水，底鼓疏密相间',
    bpm: 120,
    steps: 16,
    tracks: {
      kick: [0, 3, 6, 10, 12],
      snare: [4, 12],
      hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    },
  },
  {
    version: 1,
    id: 'rock',
    name: '摇滚',
    description: '经典摇滚反拍军鼓与切分底鼓',
    bpm: 120,
    steps: 16,
    tracks: {
      kick: [0, 3, 6, 8, 10],
      snare: [4, 12],
      hat: [0, 2, 4, 6, 8, 10, 12, 14],
    },
  },
  {
    version: 1,
    id: 'electronic',
    name: '电子',
    description: '四拍底鼓配离拍踩镲，舞曲律动',
    bpm: 120,
    steps: 16,
    tracks: {
      kick: [0, 4, 8, 12],
      snare: [4, 12],
      hat: [2, 6, 10, 14],
    },
  },
  {
    version: 1,
    id: 'hiphop',
    name: '嘻哈',
    description: '松弛切分底鼓与厚重二四拍军鼓',
    bpm: 120,
    steps: 16,
    tracks: {
      kick: [0, 6, 10, 12],
      snare: [4, 12],
      hat: [0, 2, 3, 6, 7, 10, 11, 14],
    },
  },
];

function indexFromPatterns(patterns) {
  return {
    version: 1,
    patterns: patterns.map((pattern) => ({
      id: pattern.id,
      file: `${pattern.id}.json`,
      name: pattern.name,
      description: pattern.description,
    })),
  };
}

function fallbackResult(reason) {
  return {
    patterns: BUILTIN_PATTERNS.map((pattern) => structuredClone(pattern)),
    index: indexFromPatterns(BUILTIN_PATTERNS),
    source: 'fallback',
    error: reason instanceof Error ? reason.message : String(reason),
  };
}

async function fetchJSON(fetchImpl, url) {
  const response = await fetchImpl(url);
  if (!response || response.ok === false) {
    throw new Error(`加载失败：${url}${response ? `（HTTP ${response.status}）` : ''}`);
  }
  return response.json();
}

/**
 * 加载曲库。
 *
 * @param {object} [options]
 * @param {Function|null} [options.fetchImpl] fetch 实现（测试注入）；缺省取全局 fetch
 * @param {string} [options.indexUrl] 清单地址
 * @param {string} [options.patternBase] 曲目文件目录（清单中 file 的相对根）
 * @returns {Promise<{patterns: object[], index: object, source: 'remote'|'fallback', error?: string}>}
 */
export async function loadPatternLibrary({
  fetchImpl = globalThis.fetch,
  indexUrl = DEFAULT_INDEX_URL,
  patternBase = DEFAULT_PATTERN_BASE,
} = {}) {
  try {
    if (typeof fetchImpl !== 'function') {
      throw new Error('当前环境不支持 fetch');
    }
    const index = await fetchJSON(fetchImpl, indexUrl);
    if (!index || !Array.isArray(index.patterns) || index.patterns.length === 0) {
      throw new Error('曲库清单为空或格式非法');
    }
    const patterns = [];
    for (const entry of index.patterns) {
      if (!entry || typeof entry.file !== 'string') {
        throw new Error('曲库清单缺少 file 字段');
      }
      const pattern = await fetchJSON(fetchImpl, `${patternBase}${entry.file}`);
      const { valid, errors } = validatePattern(pattern);
      if (!valid) {
        throw new Error(`曲目 ${entry.file} 非法：${errors.join('; ')}`);
      }
      patterns.push(pattern);
    }
    return { patterns, index, source: 'remote' };
  } catch (error) {
    return fallbackResult(error);
  }
}