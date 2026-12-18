/**
 * 音序器核心：3 轨 × 16 步的开关状态与循环步进推进。
 *
 * 纯逻辑模块，不依赖 DOM 与 Web Audio，供 UI 与调度器共用，并被单元测试直接覆盖。
 */

/** 默认音轨顺序（与 audio.js 的 VOICES 一致）。 */
export const TRACKS = ['kick', 'snare', 'hat'];

/** 默认一圈步数（16 步 = 4 拍 × 4 个 16 分音符）。 */
export const STEPS_PER_PATTERN = 16;

/**
 * 创建音序器状态机。
 *
 * @param {{tracks?: string[], steps?: number}} [options]
 * @returns {{
 *   tracks: string[],
 *   steps: number,
 *   getCurrentStep: () => number,
 *   toggle: (track: string, step: number) => boolean,
 *   setActive: (track: string, step: number, value: boolean) => boolean,
 *   isActive: (track: string, step: number) => boolean,
 *   activeTracksAt: (step: number) => string[],
 *   advance: () => number,
 *   setCurrentStep: (step: number) => number,
 *   snapshot: () => boolean[][],
 * }}
 */
export function createSequencer({ tracks = TRACKS, steps = STEPS_PER_PATTERN } = {}) {
  const trackList = [...tracks];
  if (trackList.length === 0) {
    throw new RangeError('音序器至少需要一条音轨');
  }
  if (!Number.isInteger(steps) || steps <= 0) {
    throw new RangeError(`步数必须为正整数，收到 ${steps}`);
  }

  const grid = trackList.map(() => new Array(steps).fill(false));
  let currentStep = 0;

  function trackIndex(track) {
    const index = trackList.indexOf(track);
    if (index === -1) {
      throw new RangeError(`未知音轨: ${track}`);
    }
    return index;
  }

  function assertStep(step) {
    if (!Number.isInteger(step) || step < 0 || step >= steps) {
      throw new RangeError(`步索引越界: ${step}（有效范围 0..${steps - 1}）`);
    }
    return step;
  }

  function setActive(track, step, value) {
    const index = trackIndex(track);
    assertStep(step);
    grid[index][step] = Boolean(value);
    return grid[index][step];
  }

  return {
    tracks: trackList,
    steps,

    get currentStep() {
      return currentStep;
    },

    getCurrentStep() {
      return currentStep;
    },

    toggle(track, step) {
      const index = trackIndex(track);
      assertStep(step);
      grid[index][step] = !grid[index][step];
      return grid[index][step];
    },

    setActive,

    isActive(track, step) {
      const index = trackIndex(track);
      assertStep(step);
      return grid[index][step];
    },

    activeTracksAt(step) {
      assertStep(step);
      return trackList.filter((_, index) => grid[index][step]);
    },

    /** 返回本轮应当发声的步号，然后推进到下一步；末尾回到 0 形成连续循环。 */
    advance() {
      const step = currentStep;
      currentStep = (currentStep + 1) % steps;
      return step;
    },

    setCurrentStep(step) {
      assertStep(step);
      currentStep = step;
      return currentStep;
    },

    snapshot() {
      return grid.map((row) => row.slice());
    },
  };
}