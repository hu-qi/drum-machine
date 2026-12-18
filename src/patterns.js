/**
 * 预置节奏与由曲目构建音序器的入口（纯逻辑，便于测试）。
 */

import { patternToSequencer } from './pattern-library.js';

/** 默认曲目：四拍底鼓 + 二四拍军鼓 + 八分音符踩镲。 */
export const DEFAULT_PATTERN = {
  version: 1,
  id: 'default',
  name: '基础节奏',
  description: '四拍底鼓 + 二四拍军鼓 + 八分音符踩镲',
  bpm: 120,
  steps: 16,
  tracks: {
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    hat: [0, 2, 4, 6, 8, 10, 12, 14],
  },
};

/** 由曲目构建音序器。 */
export function createSequencerFromPattern(pattern) {
  return patternToSequencer(pattern);
}

/** 兼容别名：返回默认曲目对应的音序器。 */
export function createDefaultSequencer() {
  return createSequencerFromPattern(DEFAULT_PATTERN);
}