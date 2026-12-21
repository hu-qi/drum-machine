/**
 * 步进调度器：Web Audio lookahead 调度，保证按当前 BPM 连续循环不漂移。
 * 支持播放中通过 setBpm 动态变速：只更新步长，不重置 currentStep。
 *
 * 思路（Chris Wilson "A Tale of Two Clocks"）：用 25ms 的 setInterval 轮询，
 * 每次把「未来 0.1s 内该响的步」提前排进 Web Audio 的时间轴，
 * 音频线程按精确时间发声，主线程抖动不会造成节奏漂移。
 *
 * 时钟、定时器、发声函数均可注入，便于单元测试用假时钟驱动。
 */

import { createSequencer } from './sequencer.js';

/** 轮询间隔（毫秒）。 */
export const LOOKAHEAD_MS = 25;

/** 提前调度的时间窗口（秒）。 */
export const SCHEDULE_AHEAD_TIME = 0.1;

/** 每个音轨步长为 16 分音符：60 秒 / BPM / 4。 */
export function stepInterval(bpm = 120) {
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new RangeError(`BPM 必须为正数，收到 ${bpm}`);
  }
  return 60 / bpm / 4;
}

const defaultTimers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
};

const silentTrigger = () => {};

/**
 * 创建调度器。
 *
 * @param {object} options
 * @param {ReturnType<typeof createSequencer>} options.sequencer 音序器（提供 advance / activeTracksAt）
 * @param {number} [options.bpm=120] 速度
 * @param {{currentTime: number}} options.clock 时钟（浏览器里传 AudioContext）
 * @param {{setInterval: Function, clearInterval: Function}} [options.timers] 定时器实现
 * @param {(track: string, time: number, step: number) => void} [options.trigger] 发声回调
 * @param {(step: number, time: number) => void} [options.onStep] 每步回调（UI 高亮用）
 * @param {() => void} [options.cancelPending] 取消「已排入时间轴、尚未发声」的声音（stop 时调用）
 */
export function createScheduler({
  sequencer,
  bpm = 120,
  clock,
  timers = defaultTimers,
  trigger = silentTrigger,
  onStep = silentTrigger,
  cancelPending = silentTrigger,
  lookaheadMs = LOOKAHEAD_MS,
  scheduleAheadTime = SCHEDULE_AHEAD_TIME,
} = {}) {
  if (!sequencer || typeof sequencer.advance !== 'function') {
    throw new TypeError('createScheduler 需要 sequencer（含 advance/activeTracksAt）');
  }
  if (!clock || typeof clock.currentTime !== 'number') {
    throw new TypeError('createScheduler 需要 clock（提供 currentTime 秒级时间）');
  }

  const interval = stepInterval(bpm);
  let currentBpm = bpm;
  let currentInterval = interval;
  let running = false;
  let timerId = null;
  let nextStepTime = 0;

  /**
   * 动态更新速度：只替换后续步长，不重置 currentStep / nextStepTime，保证播放连续。
   * 非法 BPM 抛 RangeError 且不改变当前速度。
   */
  function setBpm(nextBpm) {
    const nextInterval = stepInterval(nextBpm);
    currentBpm = nextBpm;
    currentInterval = nextInterval;
    return currentBpm;
  }

  /** 把「未来窗口内」的步提前排进时间轴。 */
  function tick() {
    if (!running) {
      return;
    }
    const now = clock.currentTime;
    // 页面被挂起/长时间卡顿后一次性追平会瞬间连发，超过 1s 迟滞则重新对齐当前时间
    if (now - nextStepTime > 1) {
      nextStepTime = now;
    }
    while (nextStepTime < now + scheduleAheadTime) {
      const step = sequencer.advance();
      const tracks = sequencer.activeTracksAt(step);
      for (const track of tracks) {
        trigger(track, nextStepTime, step);
      }
      onStep(step, nextStepTime);
      nextStepTime += currentInterval;
    }
  }

  function start() {
    if (running) {
      return;
    }
    running = true;
    sequencer.setCurrentStep(0);
    nextStepTime = clock.currentTime;
    tick();
    timerId = timers.setInterval(tick, lookaheadMs);
  }

  function stop() {
    if (!running) {
      return;
    }
    running = false;
    if (timerId !== null) {
      timers.clearInterval(timerId);
      timerId = null;
    }
    sequencer.setCurrentStep(0);
    // lookahead 已把未来 0.1s 内该响的步排进了 Web Audio 时间轴：必须一并取消，
    // 否则停止后这些节点仍会按原定时间发声。
    cancelPending();
  }

  return {
    start,
    stop,
    tick,
    setBpm,
    isRunning: () => running,
    getNextStepTime: () => nextStepTime,
    get stepInterval() {
      return currentInterval;
    },
    get bpm() {
      return currentBpm;
    },
  };
}