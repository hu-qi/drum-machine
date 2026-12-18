import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSequencer,
  TRACKS,
  STEPS_PER_PATTERN,
} from '../src/sequencer.js';

test('初始状态：3 轨 16 步全部关闭，当前步为 0', () => {
  const seq = createSequencer();
  assert.deepEqual(seq.tracks, ['kick', 'snare', 'hat']);
  assert.equal(seq.steps, 16);
  assert.equal(seq.steps, STEPS_PER_PATTERN);
  assert.deepEqual(TRACKS, ['kick', 'snare', 'hat']);
  assert.equal(seq.getCurrentStep(), 0);
  for (const track of seq.tracks) {
    for (let step = 0; step < seq.steps; step += 1) {
      assert.equal(seq.isActive(track, step), false, `${track}#${step} 初始应为关闭`);
    }
  }
});

test('toggle 切换步进，两次 toggle 幂等回到关闭状态', () => {
  const seq = createSequencer();
  assert.equal(seq.toggle('kick', 0), true);
  assert.equal(seq.isActive('kick', 0), true);
  assert.equal(seq.toggle('kick', 0), false);
  assert.equal(seq.isActive('kick', 0), false);
  // 不同轨/步互不影响
  assert.equal(seq.toggle('snare', 15), true);
  assert.equal(seq.isActive('snare', 15), true);
  assert.equal(seq.isActive('kick', 0), false);
});

test('setActive 显式设值且 snapshot 返回独立副本', () => {
  const seq = createSequencer();
  seq.setActive('hat', 4, true);
  assert.equal(seq.isActive('hat', 4), true);
  seq.setActive('hat', 4, false);
  assert.equal(seq.isActive('hat', 4), false);

  seq.setActive('snare', 2, true);
  const snap = seq.snapshot();
  assert.equal(snap[1][2], true);
  snap[1][2] = false;
  assert.equal(seq.isActive('snare', 2), true, 'snapshot 不应反向污染内部状态');
});

test('advance 按 0→15→0 循环推进且返回本轮步号', () => {
  const seq = createSequencer();
  const played = [];
  for (let i = 0; i < 34; i += 1) {
    played.push(seq.advance());
  }
  assert.deepEqual(played.slice(0, 16), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual(played.slice(16, 32), played.slice(0, 16), '第二圈顺序应与第一圈一致');
  assert.equal(played[32], 0);
  assert.equal(played[33], 1);
  assert.equal(seq.getCurrentStep(), 2);
});

test('每步激活轨集合只包含该步开启的轨', () => {
  const seq = createSequencer();
  seq.toggle('kick', 0);
  seq.toggle('hat', 0);
  seq.toggle('snare', 4);

  assert.deepEqual(seq.activeTracksAt(0), ['kick', 'hat']);
  assert.deepEqual(seq.activeTracksAt(4), ['snare']);
  assert.deepEqual(seq.activeTracksAt(1), []);
});

test('越界轨名与步索引被拒绝', () => {
  const seq = createSequencer();
  assert.throws(() => seq.toggle('clap', 0), RangeError);
  assert.throws(() => seq.toggle('kick', -1), RangeError);
  assert.throws(() => seq.toggle('kick', 16), RangeError);
  assert.throws(() => seq.isActive('clap', 0), RangeError);
  assert.throws(() => seq.isActive('kick', 99), RangeError);
  assert.throws(() => seq.activeTracksAt(16), RangeError);
  assert.throws(() => seq.setActive('kick', 16, true), RangeError);
  assert.throws(() => seq.setCurrentStep(16), RangeError);
});

test('setCurrentStep 可复位当前步（停止后回到 0）', () => {
  const seq = createSequencer();
  seq.advance();
  seq.advance();
  assert.equal(seq.getCurrentStep(), 2);
  assert.equal(seq.setCurrentStep(0), 0);
  assert.equal(seq.advance(), 0);
});