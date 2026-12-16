import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createAudioEngine,
  scheduleKick,
  scheduleSnare,
  scheduleHiHat,
  VOICES,
} from '../src/audio.js';

function param(value = 0) {
  return {
    value,
    setValueAtTime(v, t) {
      this.value = v;
      this.calls.push(['setValueAtTime', v, t]);
    },
    exponentialRampToValueAtTime(v, t) {
      this.value = v;
      this.calls.push(['exponentialRampToValueAtTime', v, t]);
    },
    linearRampToValueAtTime(v, t) {
      this.value = v;
      this.calls.push(['linearRampToValueAtTime', v, t]);
    },
    calls: [],
  };
}

function node(kind, extra = {}) {
  return {
    kind,
    connect(target) {
      this.connectedTo.push(target);
      return target;
    },
    connectedTo: [],
    ...extra,
  };
}

function fakeContext() {
  const created = { oscillators: [], gains: [], sources: [], filters: [], buffers: [] };
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    destination: node('destination'),
    created,
    createOscillator() {
      const osc = node('oscillator', {
        type: 'sine',
        frequency: param(440),
        startCalls: [],
        stopCalls: [],
        start(t) {
          this.startCalls.push(t);
        },
        stop(t) {
          this.stopCalls.push(t);
        },
      });
      created.oscillators.push(osc);
      return osc;
    },
    createGain() {
      const gain = node('gain', { gain: param(1) });
      created.gains.push(gain);
      return gain;
    },
    createBufferSource() {
      const src = node('bufferSource', {
        buffer: null,
        startCalls: [],
        stopCalls: [],
        start(t) {
          this.startCalls.push(t);
        },
        stop(t) {
          this.stopCalls.push(t);
        },
      });
      created.sources.push(src);
      return src;
    },
    createBiquadFilter() {
      const filter = node('biquad', {
        type: 'lowpass',
        frequency: param(350),
        Q: param(1),
      });
      created.filters.push(filter);
      return filter;
    },
    createBuffer(channels, length) {
      const buffer = {
        channels,
        length,
        getChannelData() {
          return new Float32Array(length);
        },
      };
      created.buffers.push(buffer);
      return buffer;
    },
  };
  return ctx;
}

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