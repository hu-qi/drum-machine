import test from 'node:test';
import assert from 'node:assert/strict';

import { createSequencer } from '../src/sequencer.js';
import {
  createScheduler,
  stepInterval,
  LOOKAHEAD_MS,
  SCHEDULE_AHEAD_TIME,
} from '../src/scheduler.js';
import { createAudioEngine } from '../src/audio.js';
import { createFakeAudioContext } from './support/fake-audio-context.js';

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

test('stop 调用注入的 cancelPending，取消已排入 lookahead 窗口的发声', () => {
  const sequencer = createSequencer();
  for (const track of sequencer.tracks) {
    for (let step = 0; step < sequencer.steps; step += 1) {
      sequencer.setActive(track, step, true);
    }
  }
  const clock = fakeClock();
  const timers = fakeTimers();
  let cancelCalls = 0;
  const scheduler = createScheduler({
    sequencer,
    clock,
    timers,
    trigger: () => {},
    cancelPending: () => {
      cancelCalls += 1;
    },
  });

  scheduler.start();
  clock.advance(stepInterval(120));
  scheduler.tick();
  assert.equal(cancelCalls, 0, '播放中不应取消已排程发声');

  scheduler.stop();
  assert.equal(cancelCalls, 1, 'stop 应取消已排入时间轴的发声节点');
  scheduler.stop();
  assert.equal(cancelCalls, 1, '重复 stop 不应重复取消');
});

test('停止后未来时间点的已调度发声不会发生（调度器 + 音频引擎联调）', () => {
  const sequencer = createSequencer();
  for (const track of sequencer.tracks) {
    for (let step = 0; step < sequencer.steps; step += 1) {
      sequencer.setActive(track, step, true);
    }
  }
  const ctx = createFakeAudioContext();
  const engine = createAudioEngine(ctx);
  const clock = fakeClock();
  const timers = fakeTimers();
  const scheduler = createScheduler({
    sequencer,
    clock,
    timers,
    trigger: (track, time) => engine.trigger(track, time),
    cancelPending: () => engine.cancelScheduled(),
  });

  scheduler.start();
  clock.advance(0.05);
  scheduler.tick();
  assert.ok(engine.pendingCount() > 0, '播放中应有已排入时间轴的发声节点');
  const scheduled = [...ctx.created.oscillators, ...ctx.created.sources];
  const future = scheduled.filter((node) => node.startCalls[0] > clock.currentTime);
  assert.ok(future.length > 0, '应有未来时间点才发声的节点');

  scheduler.stop();

  assert.equal(engine.pendingCount(), 0, '停止后登记表应清空');
  for (const node of scheduled) {
    const start = node.startCalls[0];
    const lastStop = node.stopCalls[node.stopCalls.length - 1];
    assert.ok(
      lastStop <= start,
      `停止后已排程节点 ${node.kind} 的停止时间 ${lastStop} 不应晚于起始 ${start}（否则停止后仍会发声）`,
    );
    assert.equal(node.disconnected, true, `停止后已排程节点 ${node.kind} 应断开输出`);
  }
});

test('停止后再次 start 仍能正常排程发声', () => {
  const sequencer = createSequencer();
  sequencer.toggle('kick', 0);
  const ctx = createFakeAudioContext();
  const engine = createAudioEngine(ctx);
  const clock = fakeClock();
  const timers = fakeTimers();
  const scheduler = createScheduler({
    sequencer,
    clock,
    timers,
    trigger: (track, time) => engine.trigger(track, time),
    cancelPending: () => engine.cancelScheduled(),
  });

  scheduler.start();
  clock.advance(stepInterval(120));
  scheduler.tick();
  scheduler.stop();
  const cancelled = ctx.created.oscillators.length;

  scheduler.start();
  assert.ok(engine.pendingCount() >= 1, '再次播放应立即排入第 0 步');
  assert.ok(ctx.created.oscillators.length > cancelled, '再次播放应创建新的发声节点');
  const restarted = ctx.created.oscillators[ctx.created.oscillators.length - 1];
  assert.ok(restarted.stopCalls.every((t) => t > restarted.startCalls[0] || t === 0));
});

test('setBpm：动态更新步长且不重置 currentStep（播放中切换速度）', () => {
  const sequencer = createSequencer();
  for (const track of sequencer.tracks) {
    for (let step = 0; step < sequencer.steps; step += 1) {
      sequencer.setActive(track, step, true);
    }
  }
  const clock = fakeClock();
  const timers = fakeTimers();
  const steps = [];
  const scheduler = makeScheduler({
    sequencer,
    clock,
    timers,
    onStep: (step, time) => steps.push({ step, time }),
  });

  scheduler.start();
  assert.equal(scheduler.bpm, 120);
  assert.equal(scheduler.stepInterval, stepInterval(120));

  const slow = stepInterval(60);
  scheduler.setBpm(60);
  assert.equal(scheduler.bpm, 60);
  assert.equal(scheduler.stepInterval, slow);
  assert.equal(sequencer.getCurrentStep(), 1, 'setBpm 不得重置 currentStep');

  // 切换后按新步长继续排程：上一次排程的 nextStepTime=0.125 保持不变，后续步按 0.25s 推进
  clock.advance(0.125);
  scheduler.tick();
  clock.advance(slow);
  scheduler.tick();
  clock.advance(slow);
  scheduler.tick();

  const times = steps.map((s) => s.time);
  assert.deepEqual(steps.map((s) => s.step), [0, 1, 2, 3]);
  assert.ok(Math.abs(times[2] - times[1] - slow) < 1e-9, '切换后步间隔应为新 BPM 的步长');
  assert.ok(Math.abs(times[3] - times[2] - slow) < 1e-9, '切换后步间隔应为新 BPM 的步长');
});

test('setBpm：start 前设置的速度在首次播放时生效', () => {
  const sequencer = createSequencer();
  for (const track of sequencer.tracks) {
    for (let step = 0; step < sequencer.steps; step += 1) {
      sequencer.setActive(track, step, true);
    }
  }
  const clock = fakeClock();
  const timers = fakeTimers();
  const steps = [];
  const scheduler = makeScheduler({
    sequencer,
    clock,
    timers,
    onStep: (step, time) => steps.push({ step, time }),
  });

  scheduler.setBpm(60);
  scheduler.start();
  const slow = stepInterval(60);
  for (let i = 0; i < 8; i += 1) {
    clock.advance(slow);
    scheduler.tick();
  }
  const times = steps.map((s) => s.time);
  times.forEach((time, index) => {
    assert.ok(Math.abs(time - index * slow) < 1e-9, `第 ${index} 步应按 60 BPM 步长排程`);
  });
});

test('setBpm：非法 BPM 抛 RangeError 且不改变当前速度', () => {
  const sequencer = createSequencer();
  const scheduler = makeScheduler({
    sequencer,
    clock: fakeClock(),
    timers: fakeTimers(),
  });
  assert.throws(() => scheduler.setBpm(0), RangeError);
  assert.throws(() => scheduler.setBpm(-30), RangeError);
  assert.throws(() => scheduler.setBpm(Number.NaN), RangeError);
  assert.equal(scheduler.bpm, 120);
  assert.equal(scheduler.stepInterval, stepInterval(120));
});