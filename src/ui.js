/**
 * 页面交互层：渲染 3×16 步网格、绑定点击切换、播放/停止、当前步高亮、曲目选择与自定义曲目管理。
 *
 * 与 sequencer / scheduler / audio 解耦：只负责 DOM 与把调度回调映射成高亮。
 */

import { createSequencer } from './sequencer.js';
import { createScheduler } from './scheduler.js';
import { createAudioEngine } from './audio.js';
import {
  PATTERN_VERSION,
  validatePattern,
  applyPatternToSequencer,
  sequencerToPattern,
  serializePattern,
  parsePatternJSON,
  createPatternId,
} from './pattern-library.js';

export const DEFAULT_BPM = 120;

export const TRACK_LABELS = {
  kick: 'Kick',
  snare: 'Snare',
  hat: 'Hi-Hat',
};

const PLAY_LABEL = '▶ 播放';
const STOP_LABEL = '■ 停止';

function clonePattern(pattern) {
  return structuredClone(pattern);
}

/**
 * 把鼓机挂载到根元素上。
 *
 * @param {HTMLElement} root 根容器（需存在 #grid / #play / #step-display 子节点）
 * @param {object} [options]
 * @param {ReturnType<typeof createSequencer>} [options.sequencer]
 * @param {number} [options.bpm]
 * @param {object[]} [options.patterns] 内置曲库
 * @param {object} [options.patternStore] 自定义曲目存储（createPatternStore 返回值）
 * @param {string} [options.activePatternId] 初始曲目 id
 * @param {(fileName: string, text: string) => void} [options.downloadPattern] 导出实现（测试注入）
 * @param {() => AudioContext} [options.createAudioContext]
 * @param {{setInterval: Function, clearInterval: Function}} [options.timers] 调度器定时器实现（测试注入）
 * @returns {{sequencer: object, start: Function, stop: Function, isPlaying: () => boolean, getActivePattern: () => object|null, setActivePattern: (id: string) => object|null, destroy: () => void}}
 */
export function mountDrumMachine(root, options = {}) {
  const {
    sequencer = createSequencer(),
    bpm = DEFAULT_BPM,
    patterns = [],
    patternStore = null,
    activePatternId = '',
    downloadPattern = null,
    timers,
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

  const patternSelect = root.querySelector('#pattern-select');
  const patternName = root.querySelector('#pattern-name');
  const patternSave = root.querySelector('#pattern-save');
  const patternDelete = root.querySelector('#pattern-delete');
  const patternExport = root.querySelector('#pattern-export');
  const patternImport = root.querySelector('#pattern-import');
  const patternImportFile = root.querySelector('#pattern-import-file');
  const patternStatus = root.querySelector('#pattern-status');

  const libraryPatterns = patterns.filter((pattern) => validatePattern(pattern).valid).map(clonePattern);
  const libraryIds = new Set(libraryPatterns.map((pattern) => pattern.id));
  let currentPatternId = activePatternId || libraryPatterns[0]?.id || '';

  /** 每步对应的所有单元格（用于列高亮）。 */
  const columns = Array.from({ length: sequencer.steps }, () => []);
  const cells = new Map();

  let audioContext = null;
  let scheduler = null;
  let engine = null;
  let playing = false;
  let currentBpm = bpm;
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

  function paintAll() {
    for (const track of sequencer.tracks) {
      for (let step = 0; step < sequencer.steps; step += 1) {
        paintCell(track, step);
      }
    }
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

  // —— 曲目选择与自定义曲目 ——
  function customPatterns() {
    return patternStore ? patternStore.list() : [];
  }

  function allPatterns() {
    return [...libraryPatterns, ...customPatterns()];
  }

  function findPattern(id) {
    return allPatterns().find((pattern) => pattern.id === id) ?? null;
  }

  function setStatus(message, kind = 'info') {
    if (!patternStatus) {
      return;
    }
    patternStatus.textContent = message;
    patternStatus.dataset.kind = kind;
  }

  function addOptionGroup(label, items, selectedId) {
    if (!patternSelect || items.length === 0) {
      return;
    }
    const group = doc.createElement('optgroup');
    group.label = label;
    for (const pattern of items) {
      const option = doc.createElement('option');
      option.value = pattern.id;
      option.textContent = pattern.name;
      if (pattern.id === selectedId) {
        option.selected = true;
      }
      group.appendChild(option);
    }
    patternSelect.appendChild(group);
  }

  function refreshPatternOptions(selectedId = currentPatternId) {
    if (!patternSelect) {
      return;
    }
    patternSelect.innerHTML = '';
    addOptionGroup('内置曲库', libraryPatterns, selectedId);
    addOptionGroup('自定义曲目', customPatterns(), selectedId);
    if (selectedId) {
      patternSelect.value = selectedId;
    }
  }

  function applyPattern(pattern) {
    if (!pattern) {
      return null;
    }
    // 原地逐格改写同一 sequencer：不重建实例、不重置 currentStep，播放中切换节拍连续
    applyPatternToSequencer(sequencer, pattern);
    paintAll();
    currentPatternId = pattern.id;
    const nextBpm = Number.isFinite(pattern.bpm) && pattern.bpm > 0 ? pattern.bpm : currentBpm;
    currentBpm = nextBpm;
    if (bpmLabel) {
      bpmLabel.textContent = String(currentBpm);
    }
    // 播放中切换曲目：同步调度器步长，不重置 currentStep
    if (scheduler) {
      scheduler.setBpm(currentBpm);
    }
    if (patternSelect) {
      patternSelect.value = pattern.id;
    }
    return pattern;
  }

  function defaultDownload(fileName, text) {
    if (downloadPattern) {
      downloadPattern(fileName, text);
      return;
    }
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = fileName;
    doc.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function currentPatternSnapshot() {
    const active = findPattern(currentPatternId);
    return sequencerToPattern(sequencer, {
      id: active?.id ?? currentPatternId ?? 'custom',
      name: active?.name ?? '自定义曲目',
      description: active?.description ?? '',
      bpm: active?.bpm ?? currentBpm,
    });
  }

  if (patternSelect) {
    patternSelect.addEventListener('change', () => {
      const pattern = findPattern(patternSelect.value);
      if (!pattern) {
        setStatus('曲目不存在或已删除', 'error');
        return;
      }
      applyPattern(pattern);
      setStatus(`当前曲目：${pattern.name}`);
    });
  }

  if (patternSave) {
    patternSave.addEventListener('click', () => {
      if (!patternStore) {
        setStatus('当前环境不支持保存自定义曲目', 'error');
        return;
      }
      const name = patternName?.value?.trim() ?? '';
      if (!name) {
        setStatus('请先输入曲目名称', 'error');
        patternName?.focus?.();
        return;
      }
      const active = findPattern(currentPatternId);
      // 当前是已保存的自定义曲目时复用其 id（覆盖更新），避免重复保存产生重复条目
      const existingCustomId =
        active && !libraryIds.has(active.id) && patternStore.get(active.id) ? active.id : undefined;
      const pattern = sequencerToPattern(sequencer, {
        id: existingCustomId,
        name,
        description: active?.description ?? '',
        bpm: active?.bpm ?? currentBpm,
      });
      patternStore.save(pattern);
      currentPatternId = pattern.id;
      refreshPatternOptions(pattern.id);
      setStatus(`已保存自定义曲目：${pattern.name}`);
    });
  }

  if (patternDelete) {
    patternDelete.addEventListener('click', () => {
      if (!currentPatternId || libraryIds.has(currentPatternId)) {
        setStatus('内置曲目不可删除，请先保存为自定义曲目', 'error');
        return;
      }
      if (!patternStore) {
        setStatus('当前环境不支持删除自定义曲目', 'error');
        return;
      }
      const removed = patternStore.remove(currentPatternId);
      if (!removed) {
        setStatus('曲目不存在或已删除', 'error');
        return;
      }
      const next = libraryPatterns[0] ?? null;
      currentPatternId = next?.id ?? '';
      refreshPatternOptions(currentPatternId);
      if (next) {
        applyPattern(next);
      }
      setStatus('已删除自定义曲目');
    });
  }

  if (patternExport) {
    patternExport.addEventListener('click', () => {
      const pattern = currentPatternSnapshot();
      const { valid, errors } = validatePattern(pattern);
      if (!valid) {
        setStatus(`导出失败：${errors.join('; ')}`, 'error');
        return;
      }
      const text = serializePattern(pattern);
      const fileName = `${pattern.id}.json`;
      defaultDownload(fileName, text);
      setStatus(`已导出 ${fileName}`);
    });
  }

  if (patternImport && patternImportFile) {
    patternImport.addEventListener('click', () => patternImportFile.click());
    patternImportFile.addEventListener('change', async () => {
      const file = patternImportFile.files?.[0];
      if (!file) {
        return;
      }
      try {
        if (!patternStore) {
          throw new Error('当前环境不支持保存自定义曲目');
        }
        const text = await file.text();
        const imported = parsePatternJSON(text);
        const pattern = { ...imported, version: PATTERN_VERSION };
        if (libraryIds.has(pattern.id) || patternStore.get(pattern.id)) {
          pattern.id = createPatternId(pattern.name);
        }
        patternStore.save(pattern);
        currentPatternId = pattern.id;
        refreshPatternOptions(pattern.id);
        applyPattern(pattern);
        setStatus(`已导入曲目：${pattern.name}`);
      } catch (error) {
        setStatus(`导入失败：${error.message}`, 'error');
      } finally {
        patternImportFile.value = '';
      }
    });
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
  paintAll();

  // 选中初始曲目并同步 BPM 标注（曲库首个 / 传入 id）
  const initialPattern = findPattern(currentPatternId);
  if (initialPattern) {
    applyPattern(initialPattern);
    setStatus(`当前曲目：${initialPattern.name}`);
  }
  refreshPatternOptions(currentPatternId);

  function ensureScheduler() {
    if (scheduler) {
      return;
    }
    audioContext = createAudioContext();
    engine = createAudioEngine(audioContext);
    scheduler = createScheduler({
      sequencer,
      bpm: currentBpm,
      clock: audioContext,
      timers,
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
    getActivePattern: () => findPattern(currentPatternId),
    setActivePattern(id) {
      const pattern = findPattern(id);
      if (!pattern) {
        return null;
      }
      return applyPattern(pattern);
    },
    destroy() {
      stop();
      doc.removeEventListener('keydown', onKeydown);
      grid.innerHTML = '';
      cells.clear();
      columns.length = 0;
    },
  };
}