// The words about the 500 intersections (#65): dates and counts come from the list's metadata.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ixWords, monthYear, longDate } from '../src/lib/ixlist.js';

test('dates read as words', () => {
	assert.equal(monthYear('2024-11-01'), 'November 2024');
	assert.equal(longDate('2026-11-20'), 'November 20, 2026');
	assert.equal(longDate('2026-01-05'), 'January 5, 2026');
});

test('the list words, from meta.json', () => {
	const w = ixWords({ window_start: '2024-11-01', window_end: '2026-10-31', built: '2026-11-20', lion_release: '26D', corners: '45,447' });
	assert.deepEqual(w, { start: 'November 2024', end: 'October 2026', built: 'November 20, 2026', next: 'November 2027', release: '26D', corners: '45,447' });
});

test('nothing before the metadata loads', () => {
	assert.equal(ixWords(null), null);
	assert.equal(ixWords({}), null);
});
