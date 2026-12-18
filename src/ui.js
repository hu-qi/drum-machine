/**
 * 页面交互层：渲染 3×16 步网格、绑定点击切换、播放/停止、当前步高亮。
 *
 * 与 sequencer / scheduler / audio 解耦：只负责 DOM 与把调度回调映射成高亮。
 */

import { createSequencer } from './sequencer.js';
import { createScheduler } from './scheduler.js';
import { createAudioEngine } from './audio.js';

export const DEFAULT_BPM = 120;

export const TRACK_LABELS = {
  kick: 'Kick',
  snare: 'Snare',
  hat: 'Hi-Hat',
};

const PLAY_LABEL = '▶ 播放';
const STOP_LABEL = '■ 停止';

/**
 * 把鼓机挂载到根元素上。
 *
 * @param {HTMLElement} root 根容器（需存在 #grid / #play / #step-display 子节点）
 * @param {object} [options]
 * @param {ReturnType<typeof createSequencer>} [options.sequencer]
 * @param {number} [options.bpm]
 * @param {() => AudioContext} [options.createAudioContext]
 * @returns {{sequencer: object, start: Function, stop: Function, isPlaying: () => boolean, destroy: () => void}}
 */
export function mountDrumMachine(root, options = {}) {
  const {
    sequencer = createSequencer(),
    bpm = DEFAULT_BPM,
    createAudioContext = () => {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) {
        throw new Error('当前浏览器不支持 Web Audio API');
      }
      return new Ctor();
    },
  } = options;

  if (!root) {
    throw new TypeError('mountDrumMachine 需要根元素');
  }

  const doc = root.ownerDocument;
  const grid = root.querySelector('#grid');
  const playButton = root.querySelector('#play');
  const stepDisplay = root.querySelector('#step-display');
  const bpmLabel = root.querySelector('#bpm');
  if (!grid || !playButton || !stepDisplay) {
    throw new Error('根元素缺少 #grid / #play / #step-display');
  }
  if (bpmLabel) {
    bpmLabel.textContent = String(bpm);
  }

  /** 每步对应的所有单元格（用于列高亮）。 */
  const columns = Array.from({ length: sequencer.steps }, () => []);
  const cells = new Map();

  let audioContext = null;
  let scheduler = null;
  let engine = null;
  let playing = false;
  const highlightTimers = new Set();

  function cellKey(track, step) {
    return `${track}:${step}`;
  }

  function paintCell(track, step) {
    const cell = cells.get(cellKey(track, step));
    const active = sequencer.isActive(track, step);
    cell.classList.toggle('is-active', active);
    cell.setAttribute('aria-pressed', active ? 'true' : 'false');
    cell.dataset.active = active ? 'true' : 'false';
  }

  function clearHighlight() {
    for (const timer of highlightTimers) {
      clearTimeout(timer);
    }
    highlightTimers.clear();
    for (const column of columns) {
      for (const cell of column) {
        cell.classList.remove('is-current');
      }
    }
  }

  function highlightStep(step) {
    for (const column of columns) {
      for (const cell of column) {
        cell.classList.remove('is-current');
      }
    }
    for (const cell of columns[step]) {
      cell.classList.add('is-current');
    }
    stepDisplay.textContent = `当前步：${step + 1} / ${sequencer.steps}`;
  }

  // —— 渲染网格 ——
  for (const track of sequencer.tracks) {
    const row = doc.createElement('div');
    row.className = 'grid__row';
    row.dataset.track = track;

    const label = doc.createElement('div');
    label.className = 'grid__label';
    label.textContent = TRACK_LABELS[track] ?? track;
    row.appendChild(label);

    for (let step = 0; step < sequencer.steps; step += 1) {
      const cell = doc.createElement('button');
      cell.type = 'button';
      cell.className = `grid__cell grid__cell--${track}`;
      cell.dataset.track = track;
      cell.dataset.step = String(step);
      cell.setAttribute('aria-label', `${TRACK_LABELS[track] ?? track} 第 ${step + 1} 步`);
      cell.setAttribute('aria-pressed', 'false');
      cell.dataset.active = 'false';
      if (step % 4 === 0) {
        cell.classList.add('is-beat');
      }
      cell.addEventListener('click', () => {
        sequencer.toggle(track, step);
        paintCell(track, step);
      });
      cells.set(cellKey(track, step), cell);
      columns[step].push(cell);
      row.appendChild(cell);
    }
    grid.appendChild(row);
  }

  // 初始图案（如预置节奏）需要立即反映到格子上
  for (const track of sequencer.tracks) {
    for (let step = 0; step < sequencer.steps; step += 1) {
      paintCell(track, step);
    }
  }

  function ensureScheduler() {
    if (scheduler) {
      return;
    }
    audioContext = createAudioContext();
    engine = createAudioEngine(audioContext);
    scheduler = createScheduler({
      sequencer,
      bpm,
      clock: audioContext,
      trigger: (track, time) => engine.trigger(track, time),
      // 停止时取消 lookahead 已排入时间轴的发声，避免停止后仍有声音
      cancelPending: () => engine.cancelScheduled(),
      onStep: (step, time) => {
        // 音频按 time 精确发声，高亮按同一时间点延迟到播放时刻
        const delay = Math.max(0, (time - audioContext.currentTime) * 1000);
        const timer = setTimeout(() => {
          highlightTimers.delete(timer);
          highlightStep(step);
        }, delay);
        highlightTimers.add(timer);
      },
    });
  }

  function start() {
    if (playing) {
      return;
    }
    ensureScheduler();
    if (audioContext.state === 'suspended' && typeof audioContext.resume === 'function') {
      audioContext.resume();
    }
    scheduler.start();
    playing = true;
    playButton.textContent = STOP_LABEL;
    playButton.classList.add('is-playing');
    playButton.setAttribute('aria-pressed', 'true');
  }

  function stop() {
    if (!playing) {
      return;
    }
    scheduler.stop();
    playing = false;
    playButton.textContent = PLAY_LABEL;
    playButton.classList.remove('is-playing');
    playButton.setAttribute('aria-pressed', 'false');
    clearHighlight();
    stepDisplay.textContent = '当前步：—';
  }

  playButton.addEventListener('click', () => {
    if (playing) {
      stop();
    } else {
      start();
    }
  });

  // 键盘：空格播放/暂停（按钮聚焦时不拦截）
  const onKeydown = (event) => {
    if (event.code === 'Space' && event.target !== playButton && !event.target.closest?.('.grid__cell')) {
      event.preventDefault();
      playButton.click();
    }
  };
  doc.addEventListener('keydown', onKeydown);

  return {
    sequencer,
    start,
    stop,
    isPlaying: () => playing,
    destroy() {
      stop();
      doc.removeEventListener('keydown', onKeydown);
      grid.innerHTML = '';
      cells.clear();
      columns.length = 0;
    },
  };
}
