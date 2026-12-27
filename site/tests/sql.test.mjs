// Unit tests for the dates shown, and for the old SQL that is the answer key (tests/old/). Run: npm test (node's own test runner).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateWhere, typeWhere, areaWhere } from './old/sql.js';
import { dayRange } from '../src/lib/range.js';

test('dayRange: whole months as days, capped at the newest crash', () => {
	assert.deepEqual(dayRange('2026-10', '2026-10', '2026-11-16'), ['2026-10-01', '2026-10-31']);
	assert.deepEqual(dayRange('2026-11', '2026-11', '2026-11-16'), ['2026-11-01', '2026-11-16']);
	assert.deepEqual(dayRange('2024-01', '2024-02'), ['2024-01-01', '2024-02-29']);
	assert.deepEqual(dayRange('', '2024-02'), ['', '']);
});

test('dateWhere: inclusive year-month bounds', () => {
	const w = dateWhere('2025-11', '2026-10');
	assert.match(w, /<= '202610'/);
	assert.match(w, />= '202511'/);
});

test('typeWhere: all six types on means any injury or death', () => {
	const all = { injury: { cyclist: true, motorist: true, pedestrian: true }, fatality: { cyclist: true, motorist: true, pedestrian: true }, noInjuryFatality: false };
	assert.equal(typeWhere(all), 'AND (number_of_persons_injured > 0 OR number_of_persons_killed > 0)');
});

test('areaWhere: an intersection matches every crash inside its circle, even one in two circles (#63)', () => {
	const key = 'BRONX, BRUCKNER BLVD & LONGWOOD AVE|17';
	assert.equal(areaWhere('intersection', key), `AND list_contains(intersections, '${key}')`);
	assert.equal(areaWhere('intersection', "QUEENS, 101 AVE & O'CONNOR ST|3"), "AND list_contains(intersections, 'QUEENS, 101 AVE & O''CONNOR ST|3')");
});
