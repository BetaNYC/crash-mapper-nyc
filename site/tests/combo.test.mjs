// #107: the Filter by Boundary combobox's filtering and keyboard movement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaHits, areaText, moveIndex } from '../src/lib/combo.js';

const IX = [
	{ id: '1', label: 'BRUCKNER BLVD & E 138 ST' },
	{ id: '2', label: 'QUEENS BLVD & 63 DR' },
	{ id: '3', label: 'QUEENS BLVD & WOODHAVEN BLVD' },
	{ id: '4', label: 'ATLANTIC AVE & FLATBUSH AVE' }
];

test('combo: empty term shows every area', () => {
	assert.equal(areaHits('intersection', IX, '  '), IX);
});

test('combo: typing narrows with listMatches ranking', () => {
	assert.deepEqual(areaHits('intersection', IX, 'Bruckner').map((a) => a.id), ['1']);
	assert.deepEqual(areaHits('intersection', IX, 'Queens Boulevard').map((a) => a.id), ['2', '3']);
	// the whole phrase in order beats every word somewhere
	assert.deepEqual(areaHits('intersection', IX, 'woodhaven blvd').map((a) => a.id), ['3']);
	assert.deepEqual(areaHits('intersection', IX, 'zzz'), []);
});

test('combo: picked label, numeric or string ids', () => {
	assert.equal(areaText(IX, '2'), 'QUEENS BLVD & 63 DR');
	assert.equal(areaText([{ id: 22, label: 'District 22' }], '22'), 'District 22');
	assert.equal(areaText(IX, ''), '');
	assert.equal(areaText(IX, '99'), '');
});

test('combo: arrow keys move and wrap', () => {
	assert.equal(moveIndex(-1, 'ArrowDown', 3), 0);
	assert.equal(moveIndex(0, 'ArrowDown', 3), 1);
	assert.equal(moveIndex(2, 'ArrowDown', 3), 0);
	assert.equal(moveIndex(-1, 'ArrowUp', 3), 2);
	assert.equal(moveIndex(0, 'ArrowUp', 3), 2);
	assert.equal(moveIndex(1, 'Home', 3), 1);
	assert.equal(moveIndex(0, 'ArrowDown', 0), -1);
});

test('combo: label keeps the typing cue; count words', async () => {
	const { pickPrompt, countText } = await import('../src/lib/combo.js');
	assert.equal(pickPrompt('community_board'), 'Type or pick a community board');
	assert.equal(pickPrompt('intersection'), 'Type or pick an intersection');
	assert.equal(pickPrompt('nypd_precinct'), 'Type or pick an NYPD precinct');
	assert.equal(countText(14, 500), '14 of 500 match');
	assert.equal(countText(0, 500), 'No matches');
});

test('combo: "All" only when the field is empty, never while typing', async () => {
	const { areaOptions } = await import('../src/lib/combo.js');
	assert.deepEqual(areaOptions('intersection', IX, '').map((o) => o.label), ['All', ...IX.map((a) => a.label)]);
	assert.deepEqual(areaOptions('intersection', IX, '  ')[0], { id: '', label: 'All' });
	// typing a picked area's name: first option is that area, so Down + Enter cannot un-pick
	assert.deepEqual(areaOptions('intersection', IX, 'Bruckner').map((o) => o.id), ['1']);
	assert.deepEqual(areaOptions('intersection', IX, 'zzz'), []);
});
