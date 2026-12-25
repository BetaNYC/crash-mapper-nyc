// Chart-page area search (#50): the usual ways people write each area find it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { label, searchText, selectPrompt, typeName } from '../src/lib/chart/names.js';
import { areaHits } from '../src/lib/combo.js';

const finds = (geo, key, ...terms) => {
	for (const t of terms) assert.ok(searchText(geo, key).includes(t.trim().toLowerCase()), `${t} should find ${key}`);
};

test('search: short forms', () => {
	finds('community_board', 'Queens, Community Board 401', '401', 'Queens 1', 'QN01', 'qn1', 'Queens CB 1', 'Queens CB1', 'Queens, Community Board 401');
	finds('city_council', 'City Council 22', '22', 'District 22', 'Council District 22', 'CD22', 'CD 22', 'Council 22');
	finds('assembly', 'Assembly District 36', '36', 'AD 36', 'AD36', 'Assembly 36');
	finds('senate', 'Senate District 12', 'SD 12', 'SD12', 'Senate 12', 'State Senate 12');
	finds('nypd_precinct', 'Queens, NYPD Precinct 114', '114', '114th', '114th Precinct', 'Precinct 114', 'pct 114');
	finds('nypd_precinct', 'Manhattan, NYPD Precinct 1', '1st Precinct');
	finds('nypd_precinct', 'Bronx, NYPD Precinct 43', '43rd');
	finds('borough', 'Bronx', 'BX', 'The Bronx');
});

test('search: a short form does not match another district', () => {
	assert.ok(!searchText('city_council', 'City Council 2').includes('district 22'));
	assert.ok(!searchText('assembly', 'Assembly District 23').includes('ad 36'));
});

test('type names and prompts', () => {
	assert.equal(typeName('city_council', true), 'City Council districts');
	assert.equal(typeName('assembly', true), 'Assembly districts');
	assert.equal(selectPrompt('intersection'), 'Select an intersection');
	assert.equal(selectPrompt('nypd_precinct'), 'Select an NYPD precinct');
	assert.equal(selectPrompt('community_board'), 'Select a community board');
});

// #126: the chart pages use the map's box, so the same searches go through its matcher, on the chart pages' own keys.
const matches = (geo, key, term) => areaHits(geo, [{ id: key, label: label(geo, key) }], term).length > 0;
test('chart pages: a term starts a word', () => {
	assert.ok(matches('nypd_precinct', 'Manhattan, NYPD Precinct 1', '1st Precinct'));
	assert.ok(!matches('nypd_precinct', 'Bronx, NYPD Precinct 41', '1st Precinct'));
	assert.ok(matches('community_board', 'Queens, Community Board 401', '401'));
	assert.ok(matches('community_board', 'Queens, Community Board 401', 'QN01'));
	assert.ok(matches('city_council', 'City Council 22', 'District 22'));
	assert.ok(matches('intersection', 'QUEENS, 43 ST & QUEENS BLVD|12', 'queens blvd'));
	assert.ok(!matches('intersection', 'BROOKLYN, FLATBUSH AVE & GRAND ARMY PLAZA OVAL|42', '42'));
	assert.ok(matches('neighborhood', 'Astoria', 'astor'));
	assert.ok(matches('city_council', 'City Council 22', ''));
});

// Map area lists (#66): every word typed must start a word; street words and ordinals are
// read the way the intersection names write them.
test('map list search: intersections', async () => {
	const { listMatches } = await import('../src/lib/chart/names.js');
	const key = 'BRONX, BRUCKNER BLVD & LONGWOOD AVE|12', shown = 'BRONX, BRUCKNER BLVD & LONGWOOD AVE';
	for (const t of ['bruckner', 'Bruckner Boulevard', 'bruckner longwood', 'Bruckner and Longwood', 'longwood avenue', 'bronx'])
		assert.ok(listMatches('intersection', key, shown, t), t);
	for (const t of ['ruckner', 'queens', 'bruckner street']) assert.ok(!listMatches('intersection', key, shown, t), t);
	const e138 = 'BRONX, BRUCKNER BLVD & E 138 ST|5';
	assert.ok(listMatches('intersection', e138, e138.split('|')[0], 'East 138th Street'));
	assert.ok(!listMatches('intersection', e138, e138.split('|')[0], 'E 13th'));
	assert.ok(!listMatches('intersection', key, shown, '12'), 'the id after | is not searchable');
});

// #63: names from NYC Planning's LION are spelled out (BOULEVARD, EAST 138 STREET); short forms still find them.
test('map list search: LION intersection names', async () => {
	const { listMatches } = await import('../src/lib/chart/names.js');
	const key = 'BRONX, BRUCKNER BOULEVARD & EAST 138 STREET|99005', shown = key.split('|')[0];
	for (const t of ['bruckner blvd', 'Bruckner Boulevard', 'E 138 St', 'east 138th', 'bruckner and 138'])
		assert.ok(listMatches('intersection', key, shown, t), t);
	assert.ok(!listMatches('intersection', key, shown, 'E 13th'));
	assert.ok(!listMatches('intersection', key, shown, '99005'), 'the LION node id is not searchable');
});

test('map list search: other lists use the chart search text', async () => {
	const { listMatches } = await import('../src/lib/chart/names.js');
	assert.ok(listMatches('community_board', '401', 'Queens 1 (QN01)', 'qn1'));
	assert.ok(listMatches('nypd_precinct', '1', 'Precinct 1 (Manhattan)', '1st precinct'));
	assert.ok(!listMatches('nypd_precinct', '114', 'Precinct 114 (Queens)', '1st precinct'));
	assert.ok(listMatches('nypd_precinct', '114', 'Precinct 114 (Queens)', '11'));
	assert.ok(listMatches('neighborhood', 'Bay Terrace', 'Bay Terrace (Queens)', 'bay queens'));
});

test('map list search: a name typed as written ranks first', async () => {
	const { listMatches } = await import('../src/lib/chart/names.js');
	const on = 'QUEENS, QUEENS BLVD & 63 DR', off = 'QUEENS, 101 AVE & WOODHAVEN BLVD';
	assert.equal(listMatches('intersection', `${on}|1`, on, 'Queens Boulevard'), 2);
	assert.equal(listMatches('intersection', `${off}|2`, off, 'Queens Boulevard'), 1);
});
