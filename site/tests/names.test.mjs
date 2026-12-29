// Chart area names (#47): one name per board and precinct, borough from the number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaKey, canonicalKey, label, precinctBorough } from '../src/lib/chart/names.js';
import { nameField } from './old/chart-sql.js';

test('canonicalKey: split-off board and precinct names point at the real area', () => {
	assert.equal(canonicalKey('community_board', 'Bronx, Community Board 401'), 'Queens, Community Board 401');
	assert.equal(canonicalKey('community_board', 'Manhattan, Community Board 207'), 'Bronx, Community Board 207');
	assert.equal(canonicalKey('community_board', 'Queens, Community Board 401'), 'Queens, Community Board 401');
	assert.equal(canonicalKey('community_board', 'Staten Island, Community Board 595'), 'Staten Island, Community Board 595');
	assert.equal(canonicalKey('nypd_precinct', 'Bronx, NYPD Precinct 114'), 'Queens, NYPD Precinct 114');
	assert.equal(canonicalKey('nypd_precinct', 'Manhattan, NYPD Precinct 50'), 'Bronx, NYPD Precinct 50');
	assert.equal(canonicalKey('city_council', 'City Council 22'), 'City Council 22');
	assert.equal(canonicalKey('community_board', ''), '');
	assert.equal(canonicalKey('city_council', '22'), 'City Council 22'); // a bare number is the same area, not a second one (#123)
	assert.equal(canonicalKey('senate', '07'), 'Senate District 7');
	assert.equal(canonicalKey('assembly', '36'), 'Assembly District 36');
	assert.equal(canonicalKey('city_council', ''), '');
});

test('precinctBorough: NYPD ranges', () => {
	assert.deepEqual([1, 34, 40, 52, 60, 94, 100, 115, 116, 120, 121, 123].map(precinctBorough),
		['Manhattan', 'Manhattan', 'Bronx', 'Bronx', 'Brooklyn', 'Brooklyn', 'Queens', 'Queens', 'Queens',
			'Staten Island', 'Staten Island', 'Staten Island']);
	// The 116th (Queens, 2025) is in NYC Planning's 26c precincts (#82); its key and label say Queens.
	assert.equal(canonicalKey('nypd_precinct', 'Staten Island, NYPD Precinct 116'), 'Queens, NYPD Precinct 116');
	assert.match(nameField('nypd_precinct'), /<= 116 THEN 'Queens'/);
});

test('label: the map menu labels', () => {
	assert.equal(label('community_board', 'Queens, Community Board 401'), 'Queens 1 (QN01)');
	assert.equal(label('community_board', 'Queens, Community Board 480'), 'Queens Joint Interest Area (480)');
	assert.equal(label('nypd_precinct', 'Queens, NYPD Precinct 114'), 'Precinct 114 (Queens)');
	assert.equal(label('city_council', 'City Council 22'), 'City Council 22');
	assert.equal(label('intersection', 'QUEENS, 43 ST & QUEENS BLVD|123'), 'QUEENS, 43 ST & QUEENS BLVD');
});

test('areaKey: an area\'s chart and link name comes from its own number', () => {
	assert.equal(areaKey('community_board', '401'), 'Queens, Community Board 401');
	assert.equal(areaKey('nypd_precinct', '116'), 'Queens, NYPD Precinct 116');
	assert.equal(areaKey('nypd_precinct', '1'), 'Manhattan, NYPD Precinct 1');
	assert.equal(areaKey('city_council', '22'), 'City Council 22');
	assert.equal(areaKey('senate', '7'), 'Senate District 7');
	assert.equal(areaKey('borough', 'Staten Island'), 'Staten Island');
	assert.equal(areaKey('intersection', 'QUEENS, 43 ST & QUEENS BLVD|123'), 'QUEENS, 43 ST & QUEENS BLVD|123');
});

test('nameField: boards and precincts do not read NYPD borough', () => {
	assert.doesNotMatch(nameField('community_board'), /\bborough\b/);
	assert.doesNotMatch(nameField('nypd_precinct'), /\bborough\b/);
});

test('areaHint (#108): every chart page says what its two picks do', async () => {
	const { areaHint } = await import('../src/lib/chart/names.js');
	for (const v of ['trend', 'compare', 'periods', 'vehicle', 'rank']) assert.ok(areaHint(v).length > 10, v);
	assert.equal(areaHint('map'), '');
});
