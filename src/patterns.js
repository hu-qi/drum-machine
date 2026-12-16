/**
 * 预置节奏（纯逻辑，便于测试）。
 */

import { createSequencer } from './sequencer.js';

/** 基础节奏：四拍底鼓 + 二四拍军鼓 + 八分音符踩镲。 */
export function createDefaultSequencer() {
  const sequencer = createSequencer();
  for (const step of [0, 4, 8, 12]) {
    sequencer.setActive('kick', step, true);
  }
  for (const step of [4, 12]) {
    sequencer.setActive('snare', step, true);
  }
  for (let step = 0; step < sequencer.steps; step += 2) {
    sequencer.setActive('hat', step, true);
  }
  return sequencer;
}