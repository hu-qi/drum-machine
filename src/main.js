/**
 * 页面入口：异步加载曲库后挂载鼓机；加载失败时由 loader 回落内置曲目。
 */

import { createSequencerFromPattern, DEFAULT_PATTERN } from './patterns.js';
import { createPatternStore } from './pattern-library.js';
import { loadPatternLibrary } from './pattern-loader.js';
import { mountDrumMachine } from './ui.js';

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) {
  const { patterns } = await loadPatternLibrary();
  const initialPattern = patterns[0] ?? DEFAULT_PATTERN;
  mountDrumMachine(app, {
    sequencer: createSequencerFromPattern(initialPattern),
    patterns,
    patternStore: createPatternStore(defaultStorage()),
    activePatternId: initialPattern.id,
  });
}