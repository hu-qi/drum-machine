/**
 * 曲目库纯逻辑：schema 校验、曲目与音序器双向转换、原地切换、序列化与自定义曲目存储。
 *
 * 不依赖 DOM / Web Audio / fetch，storage 与曲目数据均由调用方注入，便于 Node 单元测试。
 */

import { createSequencer, TRACKS, STEPS_PER_PATTERN } from './sequencer.js';

/** 当前曲目 schema 版本。 */
export const PATTERN_VERSION = 1;

/** 曲目允许的音轨（与音序器一致）。 */
export const PATTERN_TRACKS = Object.freeze([...TRACKS]);

/** 曲目步数。 */
export const PATTERN_STEPS = STEPS_PER_PATTERN;

/** 自定义曲目在 localStorage 中的键名。 */
export const PATTERN_STORE_KEY = 'drum-machine:patterns:v1';

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateSteps(trackName, steps, patternSteps, errors) {
  if (!Array.isArray(steps)) {
    errors.push(`曲目音轨 ${trackName} 的步号必须是数组`);
    return;
  }
  if (steps.length > patternSteps) {
    errors.push(`曲目音轨 ${trackName} 的步数（${steps.length}）不能超过 steps（${patternSteps}）`);
  }
  const seen = new Set();
  for (const step of steps) {
    if (!Number.isInteger(step)) {
      errors.push(`曲目音轨 ${trackName} 的步号必须为整数：${String(step)}`);
      continue;
    }
    if (step < 0 || step >= patternSteps) {
      errors.push(`曲目音轨 ${trackName} 的步号越界：${step}（有效范围 0..${patternSteps - 1}）`);
    }
    if (seen.has(step)) {
      errors.push(`曲目音轨 ${trackName} 的步号重复：${step}`);
    }
    seen.add(step);
  }
}

/**
 * 校验曲目 schema。
 * @param {unknown} pattern
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validatePattern(pattern) {
  const errors = [];
  if (!isPlainObject(pattern)) {
    return { valid: false, errors: ['曲目必须是对象'] };
  }
  if (pattern.version !== PATTERN_VERSION) {
    errors.push(`曲目 version 必须为 ${PATTERN_VERSION}，收到 ${String(pattern.version)}`);
  }
  if (typeof pattern.id !== 'string' || !ID_PATTERN.test(pattern.id)) {
    errors.push(`曲目 id 必须为字母/数字/下划线/短横线组成的非空字符串，收到 ${JSON.stringify(pattern.id)}`);
  }
  if (typeof pattern.name !== 'string' || pattern.name.trim() === '') {
    errors.push('曲目 name 必须为非空字符串');
  }
  if (pattern.description !== undefined && typeof pattern.description !== 'string') {
    errors.push('曲目 description 必须为字符串');
  }
  if (!Number.isFinite(pattern.bpm) || pattern.bpm <= 0) {
    errors.push(`曲目 bpm 必须为正数，收到 ${String(pattern.bpm)}`);
  }
  if (!Number.isInteger(pattern.steps) || pattern.steps <= 0) {
    errors.push(`曲目 steps 必须为正整数，收到 ${String(pattern.steps)}`);
    return { valid: false, errors };
  }
  if (pattern.steps !== PATTERN_STEPS) {
    errors.push(`曲目 steps 必须为 ${PATTERN_STEPS}，收到 ${pattern.steps}`);
  }
  if (!isPlainObject(pattern.tracks)) {
    errors.push('曲目 tracks 必须为对象');
    return { valid: false, errors };
  }
  for (const key of Object.keys(pattern.tracks)) {
    if (!PATTERN_TRACKS.includes(key)) {
      errors.push(`曲目含未知音轨：${key}`);
    }
  }
  for (const track of PATTERN_TRACKS) {
    if (!(track in pattern.tracks)) {
      errors.push(`曲目缺少音轨：${track}`);
      continue;
    }
    validateSteps(track, pattern.tracks[track], pattern.steps, errors);
  }
  return { valid: errors.length === 0, errors };
}

function assertValidPattern(pattern) {
  const { valid, errors } = validatePattern(pattern);
  if (!valid) {
    throw new TypeError(`非法曲目：${errors.join('; ')}`);
  }
  return pattern;
}

/**
 * 由曲目创建新的音序器实例（用于首次进入或重新开始，不用于播放中切换）。
 * @param {object} pattern
 */
export function patternToSequencer(pattern) {
  assertValidPattern(pattern);
  const sequencer = createSequencer({ tracks: PATTERN_TRACKS, steps: pattern.steps });
  for (const track of PATTERN_TRACKS) {
    for (const step of pattern.tracks[track]) {
      sequencer.setActive(track, step, true);
    }
  }
  return sequencer;
}

/**
 * 把音序器当前网格导出为曲目。
 * @param {object} sequencer
 * @param {{id?: string, name?: string, description?: string, bpm?: number}} [meta]
 */
export function sequencerToPattern(sequencer, meta = {}) {
  const name = typeof meta.name === 'string' && meta.name.trim() !== '' ? meta.name.trim() : '未命名曲目';
  const id = typeof meta.id === 'string' && meta.id !== '' ? meta.id : createPatternId(name);
  const grid = sequencer.snapshot();
  const tracks = {};
  sequencer.tracks.forEach((track, index) => {
    tracks[track] = grid[index]
      .map((active, step) => (active ? step : -1))
      .filter((step) => step >= 0);
  });
  return {
    version: PATTERN_VERSION,
    id,
    name,
    description: typeof meta.description === 'string' ? meta.description : '',
    bpm: Number.isFinite(meta.bpm) && meta.bpm > 0 ? meta.bpm : 120,
    steps: sequencer.steps,
    tracks,
  };
}

/**
 * 在已存在的音序器上原地应用曲目：逐格改写，不重置 currentStep、不重建实例，保证播放连续。
 * @param {object} sequencer
 * @param {object} pattern
 */
export function applyPatternToSequencer(sequencer, pattern) {
  assertValidPattern(pattern);
  for (const track of sequencer.tracks) {
    const activeSteps = pattern.tracks[track] ?? [];
    for (let step = 0; step < sequencer.steps; step += 1) {
      sequencer.setActive(track, step, activeSteps.includes(step));
    }
  }
  return sequencer;
}

/** 序列化为便于共创提交的 JSON 文本。 */
export function serializePattern(pattern) {
  assertValidPattern(pattern);
  return `${JSON.stringify(pattern, null, 2)}\n`;
}

/** 解析并校验 JSON 曲目文本，非法数据抛出可读错误。 */
export function parsePatternJSON(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new SyntaxError(`曲目 JSON 解析失败：${error.message}`);
  }
  return assertValidPattern(parsed);
}

/** 由名称生成稳定可读的曲目 id（时间戳 + 简短随机后缀避免碰撞）。 */
export function createPatternId(name) {
  const slug = String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `custom-${slug || 'pattern'}-${suffix}`;
}

function safeStorage(storage) {
  if (!storage) {
    return null;
  }
  try {
    const probe = '__drum_machine_probe__';
    storage.setItem(probe, probe);
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/**
 * 创建自定义曲目存储。storage 注入 localStorage 或测试替身；不可用时退化为内存存储。
 * @param {{getItem: Function, setItem: Function, removeItem: Function}|null} storage
 */
export function createPatternStore(storage) {
  let backend = safeStorage(storage);
  let memory = [];

  function read() {
    if (!backend) {
      return memory.map((pattern) => structuredClone(pattern));
    }
    try {
      const raw = backend.getItem(PATTERN_STORE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.filter((pattern) => validatePattern(pattern).valid);
    } catch {
      return [];
    }
  }

  function write(list) {
    memory = list.map((pattern) => structuredClone(pattern));
    if (!backend) {
      return;
    }
    try {
      backend.setItem(PATTERN_STORE_KEY, JSON.stringify(list));
    } catch {
      // 配额已满或存储被禁用：本会话退化为内存存储，不丢失刚保存的曲目
      backend = null;
    }
  }

  return {
    /** 新增或覆盖同 id 曲目，返回保存后的曲目。 */
    save(pattern) {
      const valid = assertValidPattern(pattern);
      const list = read();
      const index = list.findIndex((item) => item.id === valid.id);
      if (index >= 0) {
        list[index] = structuredClone(valid);
      } else {
        list.push(structuredClone(valid));
      }
      write(list);
      return structuredClone(valid);
    },

    /** 列举全部自定义曲目。 */
    list() {
      return read().map((pattern) => structuredClone(pattern));
    },

    /** 按 id 获取自定义曲目，未找到返回 null。 */
    get(id) {
      const found = read().find((pattern) => pattern.id === id);
      return found ? structuredClone(found) : null;
    },

    /** 删除曲目，返回是否确实删除。 */
    remove(id) {
      const list = read();
      const next = list.filter((pattern) => pattern.id !== id);
      write(next);
      return next.length !== list.length;
    },
  };
}