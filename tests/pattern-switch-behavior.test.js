import test from 'node:test';
import assert from 'node:assert/strict';

import { mountDrumMachine } from '../src/ui.js';
import { createSequencer } from '../src/sequencer.js';
import { createPatternStore, PATTERN_VERSION } from '../src/pattern-library.js';
import { createFakeAudioContext } from './support/fake-audio-context.js';
import { createFakeDocument, createMountRoot } from './support/fake-dom.js';

const ROOT_IDS = [
  'grid',
  'play',
  'step-display',
  'bpm',
  'pattern-select',
  'pattern-name',
  'pattern-save',
  'pattern-delete',
  'pattern-export',
  'pattern-import',
  'pattern-import-file',
  'pattern-status',
];

function makePattern(overrides = {}) {
  return {
    version: PATTERN_VERSION,
    id: 'pattern-a',
    name: '曲目 A',
    description: '',
    bpm: 120,
    steps: 16,
    tracks: {
      kick: [...Array(16).keys()],
      snare: [],
      hat: [],
    },
    ...overrides,
  };
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function fakeTimers() {
  let handler = null;
  return {
    timers: {
      setInterval(fn) {
        handler = fn;
        return 1;
      },
      clearInterval() {
        handler = null;
      },
    },
    tick() {
      handler?.();
    },
  };
}

function mountFixture(options = {}) {
  const doc = createFakeDocument();
  const root = createMountRoot(doc, ROOT_IDS);
  const clock = options.clock ?? createFakeAudioContext();
  const { timers, tick } = fakeTimers();
  const mounted = mountDrumMachine(root, {
    sequencer: options.sequencer ?? createSequencer(),
    patterns: options.patterns ?? [],
    patternStore: options.patternStore ?? null,
    activePatternId: options.activePatternId ?? '',
    createAudioContext: () => clock,
    timers,
  });
  return { doc, root, clock, tick, mounted };
}

test('切换非 120 BPM 曲目时，#bpm 标签与实际调度步长同步（播放中不重置 currentStep）', (t) => {
  const patternB = makePattern({ id: 'pattern-b', name: '曲目 B', bpm: 60 });
  const { root, clock, tick, mounted } = mountFixture({
    patterns: [makePattern(), patternB],
    activePatternId: 'pattern-a',
  });
  t.after(() => mounted.destroy());

  root.querySelector('#play').click();
  assert.equal(mounted.isPlaying(), true);

  const select = root.querySelector('#pattern-select');
  select.value = 'pattern-b';
  select.dispatchEvent({ type: 'change' });

  assert.equal(root.querySelector('#bpm').textContent, '60');

  // 切换发生在 clock=0：setBpm(60) 后 nextStepTime 仍为 0.125，后续步按 0.25s 推进
  clock.currentTime = 0.125;
  tick();
  clock.currentTime = 0.375;
  tick();
  clock.currentTime = 0.625;
  tick();

  const starts = clock.created.oscillators.map((osc) => osc.startCalls[0]);
  assert.equal(starts.length, 4, '应已排程 4 步发声');
  assert.ok(Math.abs(starts[1] - starts[0] - 0.125) < 1e-9);
  assert.ok(Math.abs(starts[2] - starts[1] - 0.25) < 1e-9, '切换 60 BPM 后步间隔应为 0.25s');
  assert.ok(Math.abs(starts[3] - starts[2] - 0.25) < 1e-9, '切换 60 BPM 后步间隔应为 0.25s');
  assert.equal(mounted.sequencer.getCurrentStep(), 4, '切换不得重置 currentStep');

});

test('初始曲目非 120 BPM 时，首次播放即使用曲目 BPM', (t) => {
  const pattern = makePattern({ id: 'slow', bpm: 60 });
  const { root, clock, tick, mounted } = mountFixture({
    patterns: [pattern],
    activePatternId: 'slow',
  });
  t.after(() => mounted.destroy());

  assert.equal(root.querySelector('#bpm').textContent, '60');
  root.querySelector('#play').click();
  for (let i = 1; i <= 3; i += 1) {
    clock.currentTime = i * 0.25;
    tick();
  }
  const starts = clock.created.oscillators.map((osc) => osc.startCalls[0]);
  assert.deepEqual(starts.slice(0, 4), [0, 0.25, 0.5, 0.75]);
});

test('导入非 120 BPM 曲目后，标签、存储与调度速度同步', async (t) => {
  const oc = {};
  oc.store = createPatternStore(memoryStorage());
  const { root, clock, tick, mounted } = mountFixture({
    patterns: [makePattern()],
    patternStore: oc.store,
    activePatternId: 'pattern-a',
  });
  t.after(() => mounted.destroy());
  root.querySelector('#play').click();

  const imported = makePattern({ id: 'imported', name: '导入曲目', bpm: 90 });
  const input = root.querySelector('#pattern-import-file');
  input.files = [{ text: async () => JSON.stringify(imported) }];
  input.dispatchEvent({ type: 'change' });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.ok(oc.store.get('imported'), '导入曲目应写入自定义存储');
  assert.equal(root.querySelector('#bpm').textContent, '90');

  // 切换已发生在 clock=0：nextStepTime 仍 0.125；下一次 tick 按 90 BPM 步长 60/90/4 排入两步
  const interval = 60 / 90 / 4;
  clock.currentTime = 0.2;
  tick();
  const starts = clock.created.oscillators.map((osc) => osc.startCalls[0]);
  assert.equal(starts.length, 3, '应已排程导入后的两步');
  assert.ok(Math.abs(starts[2] - starts[1] - interval) < 1e-9, '导入 90 BPM 后步间隔应随曲目 BPM 变化');
});

test('保存自定义曲目两次时复用当前自定义曲目 id，不产生重复条目', (t) => {
  const store = createPatternStore(memoryStorage());
  const { root, mounted } = mountFixture({
    patterns: [makePattern()],
    patternStore: store,
    activePatternId: 'pattern-a',
  });
  t.after(() => mounted.destroy());

  root.querySelector('#pattern-name').value = '我的曲目';
  root.querySelector('#pattern-save').click();
  assert.equal(store.list().length, 1);
  const savedId = store.list()[0].id;
  assert.match(savedId, /^custom-/);

  // 修改网格后再次保存：应更新原自定义曲目而非新建
  mounted.sequencer.toggle('snare', 4);
  root.querySelector('#pattern-save').click();
  const list = store.list();
  assert.equal(list.length, 1, '重复保存不应产生重复条目');
  assert.equal(list[0].id, savedId);
  assert.equal(store.get(savedId).tracks.snare.includes(4), true, '再次保存应覆盖为最新网格');
});