import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createAudioEngine,
  scheduleKick,
  scheduleSnare,
  scheduleHiHat,
  VOICES,
} from '../src/audio.js';
import { createFakeAudioContext } from './support/fake-audio-context.js';

const fakeContext = createFakeAudioContext;

test('VOICES 与音序器轨名一致（kick / snare / hat）', () => {
  assert.deepEqual(VOICES, ['kick', 'snare', 'hat']);
});

test('Kick 使用低频正弦下扫包络', () => {
  const ctx = fakeContext();
  scheduleKick(ctx, 0.5);

  assert.equal(ctx.created.oscillators.length, 1);
  const osc = ctx.created.oscillators[0];
  assert.equal(osc.type, 'sine');
  assert.deepEqual(osc.startCalls, [0.5]);

  const attack = osc.frequency.calls.find((c) => c[0] === 'setValueAtTime');
  const sweep = osc.frequency.calls.find((c) => c[0] === 'exponentialRampToValueAtTime');
  assert.ok(attack, '应有起始频率');
  assert.ok(sweep, '应有频率下扫');
  assert.ok(attack[1] > sweep[1], '下扫终点应低于起点');

  const gain = ctx.created.gains[0];
  assert.ok(gain.gain.calls.some((c) => c[0] === 'exponentialRampToValueAtTime'), '应有衰减包络');
  assert.ok(gain.connectedTo.includes(ctx.destination), '应接到输出');
});

test('Snare 使用噪声 + 带通滤波', () => {
  const ctx = fakeContext();
  scheduleSnare(ctx, 1.25);

  assert.equal(ctx.created.sources.length, 1);
  const noise = ctx.created.sources[0];
  assert.ok(noise.buffer, '应设置噪声 buffer');
  assert.deepEqual(noise.startCalls, [1.25]);

  assert.equal(ctx.created.filters.length, 1);
  assert.equal(ctx.created.filters[0].type, 'bandpass');
  assert.ok(ctx.created.gains.length >= 1);
});

test('Hi-Hat 使用高通噪声 + 极短包络', () => {
  const ctx = fakeContext();
  scheduleHiHat(ctx, 2);

  assert.equal(ctx.created.sources.length, 1);
  assert.equal(ctx.created.filters.length, 1);
  const filter = ctx.created.filters[0];
  assert.equal(filter.type, 'highpass');
  const cutoff = filter.frequency.value;
  assert.ok(cutoff >= 6000, `高通截止应偏高，实际 ${cutoff}`);

  const gain = ctx.created.gains[0];
  const ramp = gain.gain.calls.find((c) => c[0] === 'exponentialRampToValueAtTime');
  assert.ok(ramp);
  assert.ok(ramp[2] - 2 <= 0.06, 'Hi-Hat 包络应很短（≤60ms）');
});

test('三轨音色互不相同（分派到不同合成路径）', () => {
  const ctx = fakeContext();
  const engine = createAudioEngine(ctx);
  engine.trigger('kick', 0.1);
  engine.trigger('snare', 0.2);
  engine.trigger('hat', 0.3);

  assert.equal(ctx.created.oscillators.length, 1, 'kick 用振荡器');
  assert.equal(ctx.created.sources.length, 2, 'snare 与 hat 用噪声源');
  assert.deepEqual(
    ctx.created.filters.map((f) => f.type).sort(),
    ['bandpass', 'highpass'],
  );
});

test('同一上下文复用噪声 buffer（snare / hat 各一份），不逐步重复分配', () => {
  const ctx = fakeContext();
  const engine = createAudioEngine(ctx);
  engine.trigger('snare', 0);
  engine.trigger('snare', 0.5);
  engine.trigger('hat', 1);
  engine.trigger('hat', 1.5);
  assert.equal(ctx.created.buffers.length, 2, '应各缓存一份噪声 buffer');
});

test('未知轨名抛 RangeError，不产生任何节点', () => {
  const ctx = fakeContext();
  const engine = createAudioEngine(ctx);
  assert.throws(() => engine.trigger('cowbell', 0), RangeError);
  assert.deepEqual(ctx.created.oscillators, []);
  assert.deepEqual(ctx.created.sources, []);
});

test('trigger 省略时间时使用上下文当前时间', () => {
  const ctx = fakeContext();
  ctx.currentTime = 3.5;
  createAudioEngine(ctx).trigger('kick');
  assert.deepEqual(ctx.created.oscillators[0].startCalls, [3.5]);
});

test('取消接口清除已排入时间轴的发声节点，未来时间点不再发声', () => {
  const ctx = fakeContext();
  const engine = createAudioEngine(ctx);
  engine.trigger('kick', 5);
  engine.trigger('snare', 5.5);
  engine.trigger('hat', 5.75);

  const sources = [ctx.created.oscillators[0], ...ctx.created.sources];
  assert.equal(engine.pendingCount(), 3, '三次触发应登记三个待发声源节点');
  for (const source of sources) {
    assert.equal(source.startCalls.length, 1);
  }

  engine.cancelScheduled();

  assert.equal(engine.pendingCount(), 0, '取消后登记表应清空');
  for (const source of sources) {
    const start = source.startCalls[0];
    const lastStop = source.stopCalls[source.stopCalls.length - 1];
    assert.ok(
      lastStop <= start,
      `取消后的停止时间 ${lastStop} 必须不晚于起始 ${start}（Web Audio 语义：stop ≤ start 即不发声）`,
    );
    assert.equal(source.disconnected, true, '取消应同时断开输出，避免残留发声');
  }
});

test('取消后再次触发照常排程发声（取消不影响后续播放）', () => {
  const ctx = fakeContext();
  const engine = createAudioEngine(ctx);
  engine.trigger('kick', 5);
  engine.cancelScheduled();

  engine.trigger('hat', 6);
  assert.equal(engine.pendingCount(), 1);
  const hat = ctx.created.sources[ctx.created.sources.length - 1];
  assert.deepEqual(hat.startCalls, [6], '新触发应按传入时间排程');
  assert.deepEqual(hat.stopCalls, [6.06], '新触发不应带有取消产生的 stop(0)');
  assert.equal(hat.disconnected, false);
});

test('重复取消是幂等的，不抛异常也不误伤后续节点', () => {
  const ctx = fakeContext();
  const engine = createAudioEngine(ctx);
  engine.trigger('snare', 2);
  engine.cancelScheduled();
  assert.doesNotThrow(() => engine.cancelScheduled());
  assert.equal(engine.pendingCount(), 0);
});