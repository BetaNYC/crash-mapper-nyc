// Picking areas on the chart pages (#48).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPicks } from '../src/lib/chart/names.js';

test('nextPicks', () => {
	assert.deepEqual(nextPicks('', '', 'A'), { primary: 'A', secondary: '' });
	assert.deepEqual(nextPicks('A', '', 'B'), { primary: 'A', secondary: 'B' });
	assert.deepEqual(nextPicks('A', 'B', 'C'), { primary: 'A', secondary: 'C' }, 'a third replaces the second');
	assert.deepEqual(nextPicks('A', 'B', 'A'), { primary: '', secondary: 'B' });
	assert.deepEqual(nextPicks('A', 'B', 'B'), { primary: 'A', secondary: '' });
	assert.deepEqual(nextPicks('', 'B', 'C'), { primary: 'C', secondary: 'B' }, 'an empty first slot fills first');
	assert.deepEqual(nextPicks('', 'B', 'B'), { primary: '', secondary: '' });
});
