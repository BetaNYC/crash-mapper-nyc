// Chart-page area search (#50): the usual ways people write each area find it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matches, searchText, selectPrompt, typeName } from '../src/lib/chart/names.js';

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

test('matches: a term starts a word', () => {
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
