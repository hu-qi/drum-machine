import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultSequencer, createSequencerFromPattern, DEFAULT_PATTERN } from '../src/patterns.js';
import { validatePattern } from '../src/pattern-library.js';

test('createSequencerFromPattern：按曲目构建音序器', () => {
  const sequencer = createSequencerFromPattern({
    version: 1,
    id: 'fixture',
    name: '夹具',
    description: '',
    bpm: 100,
    steps: 16,
    tracks: { kick: [1], snare: [2], hat: [3] },
  });
  assert.deepEqual(sequencer.activeTracksAt(1), ['kick']);
  assert.deepEqual(sequencer.activeTracksAt(2), ['snare']);
  assert.deepEqual(sequencer.activeTracksAt(3), ['hat']);
});

test('createDefaultSequencer：保留兼容别名且与默认曲目一致', () => {
  assert.equal(validatePattern(DEFAULT_PATTERN).valid, true);
  const legacy = createDefaultSequencer();
  const fromPattern = createSequencerFromPattern(DEFAULT_PATTERN);
  assert.deepEqual(legacy.snapshot(), fromPattern.snapshot());
  assert.deepEqual(legacy.activeTracksAt(0), ['kick', 'hat']);
  assert.deepEqual(legacy.activeTracksAt(4), ['kick', 'snare', 'hat']);
});