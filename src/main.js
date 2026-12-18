/**
 * 页面入口：预置一段基础节奏后挂载鼓机。
 */

import { createDefaultSequencer } from './patterns.js';
import { mountDrumMachine } from './ui.js';

const app = typeof document === 'undefined' ? null : document.getElementById('app');
if (app) {
  mountDrumMachine(app, { sequencer: createDefaultSequencer() });
}