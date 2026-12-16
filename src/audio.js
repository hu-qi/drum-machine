/**
 * 三轨音色合成（Web Audio API，无外部音频资源）。
 *
 * Kick：正弦波低频下扫 + 快速衰减
 * Snare：短噪声 + 带通滤波 + 衰减包络
 * Hi-Hat：短噪声 + 高通滤波 + 极短包络
 */

/** 音轨名（与 sequencer.js 的 TRACKS 一致）。 */
export const VOICES = ['kick', 'snare', 'hat'];

const noiseCache = new WeakMap();

/** 噪声 buffer 按「上下文 + 时长」缓存，避免每步重复分配（snare 与 hat 时长不同，各留一份）。 */
function makeNoiseBuffer(context, duration) {
  let byDuration = noiseCache.get(context);
  if (!byDuration) {
    byDuration = new Map();
    noiseCache.set(context, byDuration);
  }
  const key = duration.toFixed(4);
  const cached = byDuration.get(key);
  if (cached) {
    return cached;
  }
  const frames = Math.max(1, Math.floor(context.sampleRate * duration));
  const buffer = context.createBuffer(1, frames, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  byDuration.set(key, buffer);
  return buffer;
}

function connect(source, ...chain) {
  let node = source;
  for (const next of chain) {
    node.connect(next);
    node = next;
  }
  return node;
}

/** Kick：150Hz → 40Hz 的正弦下扫，配 250ms 指数衰减。 */
export function scheduleKick(context, time) {
  const osc = context.createOscillator();
  const gain = context.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, time);
  osc.frequency.exponentialRampToValueAtTime(40, time + 0.12);

  gain.gain.setValueAtTime(1, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.25);

  connect(osc, gain, context.destination);
  osc.start(time);
  osc.stop(time + 0.3);
}

/** Snare：200ms 噪声经带通（~1.8kHz），180ms 衰减包络。 */
export function scheduleSnare(context, time) {
  const noise = context.createBufferSource();
  noise.buffer = makeNoiseBuffer(context, 0.2);

  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1800, time);
  filter.Q.value = 0.8;

  const gain = context.createGain();
  gain.gain.setValueAtTime(0.7, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

  connect(noise, filter, gain, context.destination);
  noise.start(time);
  noise.stop(time + 0.2);
}

/** Hi-Hat：60ms 噪声经高通（7kHz），50ms 极短包络。 */
export function scheduleHiHat(context, time) {
  const noise = context.createBufferSource();
  noise.buffer = makeNoiseBuffer(context, 0.06);

  const filter = context.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(7000, time);
  filter.Q.value = 0.7;

  const gain = context.createGain();
  gain.gain.setValueAtTime(0.5, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);

  connect(noise, filter, gain, context.destination);
  noise.start(time);
  noise.stop(time + 0.06);
}

const voicesByTrack = {
  kick: scheduleKick,
  snare: scheduleSnare,
  hat: scheduleHiHat,
};

/**
 * 创建音频引擎：把轨名分派到对应合成函数。
 *
 * @param {AudioContext} context
 * @returns {{context: AudioContext, trigger: (track: string, time?: number) => void}}
 */
export function createAudioEngine(context) {
  if (!context) {
    throw new TypeError('createAudioEngine 需要 AudioContext');
  }
  return {
    context,
    trigger(track, time = context.currentTime) {
      const schedule = voicesByTrack[track];
      if (!schedule) {
        throw new RangeError(`未知音轨: ${track}`);
      }
      schedule(context, time);
    },
  };
}