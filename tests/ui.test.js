import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { createDefaultSequencer } from '../src/patterns.js';
import { TRACK_LABELS, DEFAULT_BPM } from '../src/ui.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

test('预置节奏：底鼓四拍、军鼓二四拍、踩镲八分音符', () => {
  const sequencer = createDefaultSequencer();
  assert.deepEqual(sequencer.activeTracksAt(0), ['kick', 'hat']);
  assert.deepEqual(sequencer.activeTracksAt(4), ['kick', 'snare', 'hat']);
  assert.deepEqual(sequencer.activeTracksAt(2), ['hat']);
  assert.deepEqual(sequencer.activeTracksAt(1), []);
  assert.equal(sequencer.isActive('snare', 12), true);
  assert.equal(sequencer.isActive('snare', 0), false);
});

test('轨名标签与默认 BPM 覆盖三条轨', () => {
  assert.deepEqual(Object.keys(TRACK_LABELS), ['kick', 'snare', 'hat']);
  assert.equal(DEFAULT_BPM, 120);
});

test('index.html 提供网格容器、播放按钮、步号显示与模块入口', async () => {
  const html = await readFile(join(repoRoot, 'index.html'), 'utf8');
  assert.match(html, /id="grid"[^>]*role="grid"/, '应有带 role=grid 的网格容器');
  assert.match(html, /id="play"[^>]*type="button"/, '应有播放按钮');
  assert.match(html, /id="step-display"/, '应有当前步显示');
  assert.match(html, /id="bpm">120</, 'BPM 标注应为 120');
  assert.match(html, /<script type="module" src="\.\/src\/main\.js"><\/script>/, '应以 ES Module 引入入口');
  assert.match(html, /href="\.\/style\.css"/, '应引入样式表');
});

test('style.css 定义了当前步高亮与激活态样式', async () => {
  const css = await readFile(join(repoRoot, 'style.css'), 'utf8');
  assert.match(css, /\.grid__cell\.is-current/, '应有当前步高亮规则');
  assert.match(css, /\.grid__cell\.is-active/, '应有激活格样式');
  assert.match(css, /grid-template-columns:\s*72px repeat\(16,/, '网格应为标签列 + 16 步列');
});