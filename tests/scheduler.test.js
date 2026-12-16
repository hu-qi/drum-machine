import test from 'node:test';
import assert from 'node:assert/strict';

import { createSequencer } from '../src/sequencer.js';
import {
  createScheduler,
  stepInterval,
  LOOKAHEAD_MS,
  SCHEDULE_AHEAD_TIME,
} from '../src/scheduler.js';

function fakeClock(start = 0) {
  let time = start;
  return {
    get currentTime() {
      return time;
    },
    advance(seconds) {
      time += seconds;
    },
  };
}

function fakeTimers() {
  const active = new Map();
  let seq = 0;
  return {
    setInterval(fn, ms) {
      seq += 1;
      active.set(seq, { fn, ms });
      this.intervals.push(ms);
      return seq;
    },
    clearInterval(id) {
      active.delete(id);
    },
    intervals: [],
    get size() {
      return active.size;
    },
  };
}

function makeScheduler({ sequencer, clock, timers, triggers = [], onStep = null, bpm = 120 }) {
  return createScheduler({
    sequencer,
    bpm,
    clock,
    timers,
    trigger: (track, time, step) => triggers.push({ track, time, step }),
    onStep: onStep ?? (() => {}),
  });
}

test('步长 = 60 / BPM / 4（16 分音符），默认常量符合 spec', () => {
  assert.equal(stepInterval(120), 0.125);
  assert.equal(stepInterval(60), 0.25);
  assert.equal(LOOKAHEAD_MS, 25);
  assert.equal(SCHEDULE_AHEAD_TIME, 0.1);
});

test('start 后按步顺序触发，16 步一圈后回到第 0 步，不丢步不重复', () => {
  const sequencer = createSequencer();
  for (const track of sequencer.tracks) {
    for (let step = 0; step < sequencer.steps; step += 1) {
      sequencer.setActive(track, step, true);
    }
  }
  const clock = fakeClock();
  const timers = fakeTimers();
  const triggers = [];
  const steps = [];
  const scheduler = makeScheduler({
    sequencer,
    clock,
    timers,
    triggers,
    onStep: (step, time) => steps.push({ step, time }),
  });

  scheduler.start();
  assert.equal(scheduler.isRunning(), true);
  assert.equal(timers.size, 1, 'start 后应注册 25ms 轮询定时器');
  assert.deepEqual(timers.intervals, [LOOKAHEAD_MS]);

  const interval = stepInterval(120);
  // start() 已即时排入第 0 步，再补 31 次轮询即覆盖完整两圈（32 步）
  for (let i = 0; i < 31; i += 1) {
    clock.advance(interval);
    scheduler.tick();
  }

  const expectedOrder = [...Array(16).keys(), ...Array(16).keys()];
  assert.deepEqual(
    steps.map((s) => s.step),
    expectedOrder,
    '两圈步进顺序应为 0..15, 0..15',
  );

  // 每步时间严格成等差数列 → 不漂移
  steps.forEach((entry, index) => {
    assert.ok(
      Math.abs(entry.time - index * interval) < 1e-9,
      `第 ${index} 步应在 ${index * interval}s，实际 ${entry.time}s`,
    );
  });

  // 3 轨 × 32 步全部触发，无额外触发
  assert.equal(triggers.length, 3 * 32);
  assert.deepEqual(triggers[0], { track: 'kick', time: 0, step: 0 });
  assert.deepEqual(triggers[1], { track: 'snare', time: 0, step: 0 });
  assert.deepEqual(triggers[2], { track: 'hat', time: 0, step: 0 });
});

test('非激活步不触发发声，只触发该步开启的轨', () => {
  const sequencer = createSequencer();
  sequencer.toggle('kick', 0);
  sequencer.toggle('hat', 2);
  const clock = fakeClock();
  const timers = fakeTimers();
  const triggers = [];
  const scheduler = makeScheduler({ sequencer, clock, timers, triggers });

  scheduler.start();
  const interval = stepInterval(120);
  // start() 已排入第 0 步，再补 15 次轮询覆盖一圈
  for (let i = 0; i < 15; i += 1) {
    clock.advance(interval);
    scheduler.tick();
  }

  assert.deepEqual(triggers, [
    { track: 'kick', time: 0, step: 0 },
    { track: 'hat', time: 2 * interval, step: 2 },
  ]);
});

test('全空的图案不产生任何触发', () => {
  const sequencer = createSequencer();
  const clock = fakeClock();
  const timers = fakeTimers();
  const triggers = [];
  const scheduler = makeScheduler({ sequencer, clock, timers, triggers });

  scheduler.start();
  for (let i = 0; i < 15; i += 1) {
    clock.advance(stepInterval(120));
    scheduler.tick();
  }
  assert.deepEqual(triggers, []);
});

test('stop 后清理定时器且不再调度', () => {
  const sequencer = createSequencer();
  sequencer.toggle('kick', 0);
  const clock = fakeClock();
  const timers = fakeTimers();
  const triggers = [];
  const steps = [];
  const scheduler = makeScheduler({
    sequencer,
    clock,
    timers,
    triggers,
    onStep: (step) => steps.push(step),
  });

  scheduler.start();
  clock.advance(stepInterval(120));
  scheduler.tick();
  const before = triggers.length;
  assert.ok(before > 0);

  scheduler.stop();
  assert.equal(scheduler.isRunning(), false);
  assert.equal(timers.size, 0, 'stop 应清除轮询定时器');

  for (let i = 0; i < 8; i += 1) {
    clock.advance(stepInterval(120));
    scheduler.tick();
  }
  assert.equal(triggers.length, before, 'stop 后 tick 不得再触发');
  assert.equal(sequencer.getCurrentStep(), 0, 'stop 后步进应复位到 0');
});

test('播放中编辑步进，下一圈生效', () => {
  const sequencer = createSequencer();
  sequencer.toggle('kick', 0);
  const clock = fakeClock();
  const timers = fakeTimers();
  const triggers = [];
  const scheduler = makeScheduler({ sequencer, clock, timers, triggers });

  scheduler.start();
  const interval = stepInterval(120);
  for (let i = 0; i < 15; i += 1) {
    clock.advance(interval);
    scheduler.tick();
  }
  assert.equal(triggers.length, 1, '第一圈只有 kick 第 0 步发声');
  assert.equal(triggers.filter((t) => t.track === 'snare').length, 0, '第一圈不应有 snare');

  // 实时编辑：第二圈开启 snare 第 5 步
  sequencer.toggle('snare', 5);
  for (let i = 0; i < 16; i += 1) {
    clock.advance(interval);
    scheduler.tick();
  }

  const snareHits = triggers.filter((t) => t.track === 'snare');
  assert.equal(snareHits.length, 1, '第二圈 snare 只应在第 5 步响一次');
  assert.equal(snareHits[0].step, 5);
  assert.ok(Math.abs(snareHits[0].time - 16 * interval - 5 * interval) < 1e-9);
});

test('重复 start 不重复注册定时器', () => {
  const sequencer = createSequencer();
  const clock = fakeClock();
  const timers = fakeTimers();
  const scheduler = makeScheduler({ sequencer, clock, timers });

  scheduler.start();
  scheduler.start();
  assert.equal(timers.size, 1);
});

test('缺少 sequencer 时构造失败', () => {
  assert.throws(() => createScheduler({ clock: fakeClock(), timers: fakeTimers() }), TypeError);
});