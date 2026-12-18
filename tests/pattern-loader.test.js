import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { loadPatternLibrary } from '../src/pattern-loader.js';
import { validatePattern } from '../src/pattern-library.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const patternsDir = join(repoRoot, 'patterns');

test('loadPatternLibrary：按清单加载全部曲目', async () => {
  const index = JSON.parse(await readFile(join(patternsDir, 'index.json'), 'utf8'));
  const files = new Map();
  files.set('./patterns/index.json', index);
  for (const entry of index.patterns) {
    files.set(`./patterns/${entry.file}`, JSON.parse(await readFile(join(patternsDir, entry.file), 'utf8')));
  }

  const fetchImpl = async (url) => ({
    ok: files.has(url),
    status: files.has(url) ? 200 : 404,
    json: async () => {
      if (!files.has(url)) {
        throw new Error(`404 ${url}`);
      }
      return files.get(url);
    },
  });

  const result = await loadPatternLibrary({ fetchImpl, patternBase: './patterns/' });
  assert.equal(result.source, 'remote');
  assert.equal(result.patterns.length, index.patterns.length);
  assert.ok(result.patterns.some((pattern) => pattern.name === '东方红'));
  assert.ok(result.patterns.some((pattern) => pattern.name === '流水'));
  for (const pattern of result.patterns) {
    assert.equal(validatePattern(pattern).valid, true);
  }
});

test('loadPatternLibrary：网络失败回落内置曲库', async () => {
  const fetchImpl = async () => {
    throw new Error('offline');
  };
  const result = await loadPatternLibrary({ fetchImpl, patternBase: './patterns/' });
  assert.equal(result.source, 'fallback');
  assert.ok(result.patterns.length >= 4);
  assert.ok(result.patterns.some((pattern) => pattern.name === '东方红'));
  assert.ok(result.patterns.some((pattern) => pattern.name === '流水'));
  for (const pattern of result.patterns) {
    assert.equal(validatePattern(pattern).valid, true);
  }
});

test('loadPatternLibrary：损坏 JSON 回落内置曲库', async () => {
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    json: async () => {
      if (url.endsWith('index.json')) {
        return { version: 1, patterns: [{ id: 'x', file: 'broken.json', name: '坏文件' }] };
      }
      throw new SyntaxError('Unexpected token');
    },
  });
  const result = await loadPatternLibrary({ fetchImpl, patternBase: './patterns/' });
  assert.equal(result.source, 'fallback');
  assert.ok(result.patterns.some((pattern) => pattern.name === '东方红'));
});

test('patterns 目录：一曲一 JSON 且 schema 一致', async () => {
  const index = JSON.parse(await readFile(join(patternsDir, 'index.json'), 'utf8'));
  assert.ok(index.patterns.length >= 4);
  const names = index.patterns.map((entry) => entry.name);
  assert.ok(names.includes('东方红'));
  assert.ok(names.includes('流水'));

  const ids = new Set();
  for (const entry of index.patterns) {
    assert.ok(!ids.has(entry.id), `id 重复：${entry.id}`);
    ids.add(entry.id);
    const raw = await readFile(join(patternsDir, entry.file), 'utf8');
    const pattern = JSON.parse(raw);
    assert.equal(validatePattern(pattern).valid, true, `${entry.file} schema 非法`);
    assert.equal(pattern.id, entry.id);
    assert.equal(pattern.name, entry.name);
  }

  const jsonFiles = (await readdir(patternsDir)).filter((name) => name.endsWith('.json') && name !== 'index.json');
  assert.equal(jsonFiles.length, index.patterns.length, '清单应覆盖目录内全部曲目');
});