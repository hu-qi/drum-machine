import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PATTERN_VERSION,
  validatePattern,
  patternToSequencer,
  sequencerToPattern,
  applyPatternToSequencer,
  serializePattern,
  parsePatternJSON,
  createPatternStore,
  PATTERN_STORE_KEY,
} from '../src/pattern-library.js';
import { createSequencer } from '../src/sequencer.js';

function samplePattern(overrides = {}) {
  return {
    version: PATTERN_VERSION,
    id: 'sample',
    name: '示例曲目',
    description: '用于测试',
    bpm: 120,
    steps: 16,
    tracks: {
      kick: [0, 4, 8, 12],
      snare: [4, 12],
      hat: [0, 2, 4, 6, 8, 10, 12, 14],
    },
    ...overrides,
  };
}

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

test('validatePattern：合法曲目通过', () => {
  const result = validatePattern(samplePattern());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test('validatePattern：非法曲目给出可读错误', () => {
  const cases = [
    [null, '曲目'],
    [samplePattern({ version: 2 }), 'version'],
    [samplePattern({ id: '' }), 'id'],
    [samplePattern({ name: '' }), 'name'],
    [samplePattern({ bpm: 0 }), 'bpm'],
    [samplePattern({ steps: 0 }), 'steps'],
    [samplePattern({ tracks: null }), 'tracks'],
    [samplePattern({ tracks: { kick: [0], snare: [4], hat: [2], cowbell: [1] } }), 'cowbell'],
    [samplePattern({ tracks: { kick: [0], snare: [4] } }), 'hat'],
    [samplePattern({ tracks: { kick: [0, 16], snare: [4], hat: [2] } }), '越界'],
    [samplePattern({ tracks: { kick: [0, 0], snare: [4], hat: [2] } }), '重复'],
    [samplePattern({ tracks: { kick: [0, '1'], snare: [4], hat: [2] } }), '整数'],
  ];
  for (const [pattern, keyword] of cases) {
    const result = validatePattern(pattern);
    assert.equal(result.valid, false, `应判非法：${JSON.stringify(pattern)}`);
    assert.ok(
      result.errors.some((message) => message.includes(keyword)),
      `错误应包含「${keyword}」，实际：${result.errors.join('; ')}`,
    );
  }
});

test('patternToSequencer / sequencerToPattern：双向往返一致', () => {
  const pattern = samplePattern();
  const sequencer = patternToSequencer(pattern);
  assert.deepEqual(sequencer.activeTracksAt(0), ['kick', 'hat']);
  assert.deepEqual(sequencer.activeTracksAt(4), ['kick', 'snare', 'hat']);
  assert.deepEqual(sequencer.activeTracksAt(1), []);

  const roundTrip = sequencerToPattern(sequencer, {
    id: pattern.id,
    name: pattern.name,
    description: pattern.description,
    bpm: pattern.bpm,
  });
  assert.deepEqual(roundTrip, pattern);
});

test('patternToSequencer：非法曲目抛出可读错误', () => {
  assert.throws(() => patternToSequencer(samplePattern({ id: '' })), /id/);
});

test('applyPatternToSequencer：原地改写且不重置 currentStep', () => {
  const sequencer = patternToSequencer(samplePattern());
  sequencer.setCurrentStep(7);
  const before = sequencer.snapshot();

  const applied = applyPatternToSequencer(
    sequencer,
    samplePattern({
      id: 'other',
      tracks: { kick: [3], snare: [], hat: [1, 9] },
    }),
  );

  assert.equal(applied, sequencer);
  assert.equal(sequencer.getCurrentStep(), 7);
  assert.deepEqual(sequencer.activeTracksAt(7), []);
  assert.deepEqual(sequencer.activeTracksAt(3), ['kick']);
  assert.deepEqual(sequencer.activeTracksAt(1), ['hat']);
  assert.notDeepEqual(sequencer.snapshot(), before);
});

test('serializePattern / parsePatternJSON：导入导出往返', () => {
  const pattern = samplePattern();
  const text = serializePattern(pattern);
  assert.equal(text.trim().endsWith('}'), true);
  assert.deepEqual(parsePatternJSON(text), pattern);
  assert.throws(() => parsePatternJSON('{ not json'), /JSON/);
  assert.throws(() => parsePatternJSON('{"version":9}'), /version/);
});

test('createPatternStore：保存 / 列举 / 获取 / 删除并持久化', () => {
  const storage = memoryStorage();
  const store = createPatternStore(storage);

  const saved = store.save(samplePattern());
  assert.equal(saved.id, 'sample');
  assert.equal(store.list().length, 1);
  assert.equal(store.get('sample').name, '示例曲目');
  assert.ok(storage.getItem(PATTERN_STORE_KEY).includes('sample'));

  const reloaded = createPatternStore(storage);
  assert.equal(reloaded.list().length, 1);

  assert.equal(store.remove('sample'), true);
  assert.equal(store.remove('sample'), false);
  assert.equal(store.list().length, 0);
});

test('createPatternStore：拒绝非法曲目', () => {
  const store = createPatternStore(memoryStorage());
  assert.throws(() => store.save(samplePattern({ name: '' })), /name/);
});

test('createPatternStore：storage 不可用时退化为内存', () => {
  const broken = {
    getItem() {
      throw new Error('storage disabled');
    },
    setItem() {
      throw new Error('storage disabled');
    },
    removeItem() {
      throw new Error('storage disabled');
    },
  };
  const store = createPatternStore(broken);
  store.save(samplePattern());
  assert.equal(store.list().length, 1);
  assert.equal(createPatternStore(null).list().length, 0);
});

test('sequencerToPattern：未提供 id 时自动生成且合法', () => {
  const sequencer = createSequencer();
  const pattern = sequencerToPattern(sequencer, { name: '自定义' });
  assert.match(pattern.id, /^custom-/);
  assert.equal(validatePattern(pattern).valid, true);
});
test('applyPatternToSequencer：切换过程不调用 advance / setCurrentStep（播放态不被重置）', () => {
  const sequencer = patternToSequencer(samplePattern());
  sequencer.setCurrentStep(9);
  let advanceCalls = 0;
  let setStepCalls = 0;
  const originalAdvance = sequencer.advance;
  const originalSetStep = sequencer.setCurrentStep;
  sequencer.advance = (...args) => {
    advanceCalls += 1;
    return originalAdvance(...args);
  };
  sequencer.setCurrentStep = (...args) => {
    setStepCalls += 1;
    return originalSetStep(...args);
  };

  applyPatternToSequencer(sequencer, samplePattern({ id: 'other2', tracks: { kick: [2], snare: [], hat: [] } }));

  assert.equal(advanceCalls, 0);
  assert.equal(setStepCalls, 0);
  assert.equal(sequencer.getCurrentStep(), 9);
});
