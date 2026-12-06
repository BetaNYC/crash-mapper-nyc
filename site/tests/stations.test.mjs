// The NYPD station houses layer (src/lib/stations.js, #99). Ported from BetaNYC/bikestat
// tests/stations.test.mjs; this site keeps its link keys in +page.svelte, so the link test reads it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as SH from '../src/lib/stations.js';

const house = (precinct, extra = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-73.96, 40.77] },
	properties: { precinct, name: `${precinct}th Precinct`, address: '153 East 67th Street', borough: 'Manhattan',
		source_url: 'https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page', checked: '2026-12-04', ...extra } });

test('the shield is the NYSDS blue, never red', () => {
	assert.equal(SH.BLUE, '#2359a8');
	const svg = SH.shieldSVG();
	assert.ok(svg.includes(SH.BLUE));
	for (const red of ['#f03b20', '#fd8d3c', '#ff0000', '#b3261e']) assert.ok(!svg.toLowerCase().includes(red));
	assert.match(svg, /width="40" height="46"/);
});

test('every house is drawn, whatever the filters', () => {
	const fc = { features: [house(19), house(17), house(22)] };
	assert.deepEqual(SH.visible(fc).features.map((f) => f.properties), [{ k: 0 }, { k: 1 }, { k: 2 }]);
	assert.equal(SH.visible.length, 1);
	assert.equal(SH.visible(null).features.length, 0);
	assert.match(SH.LAYER_SCOPE, /ignores every filter, areas included/);
});

test('the switch: off by default, kept in the link as sh=1', () => {
	assert.equal(SH.readLayer('1'), true);
	assert.equal(SH.readLayer('yes'), false);
	assert.equal(SH.readLayer(null), false);
	assert.equal(SH.writeLayer(true), '1');
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	assert.match(page, /let sh = \$state\(\{ on: false/);
	assert.match(page, /if \(sh\.on\) q\.set\('sh', ST\.writeLayer\(true\)\)/);
	assert.match(page, /ST\.readLayer\(q\.get\('sh'\)\)/);
});

test('card: the house, its address, one source line, no numbers', () => {
	assert.equal(SH.title({ precinct: 19 }), 'NYPD 19th Precinct station house');
	assert.equal(SH.title({ precinct: 103 }), 'NYPD 103rd Precinct station house');
	assert.equal(SH.title({ precinct: 14 }), 'NYPD Midtown South Precinct (14th) station house');
	const html = SH.popup(house(19).properties);
	assert.match(html, /153 East 67th Street, Manhattan/);
	assert.equal((html.match(/<a /g) ?? []).length, 1);
	assert.match(html, /placed on the map by BetaNYC/);
	const odd = SH.popup(house(5, { address: '<b>19 Elizabeth</b>', source_url: 'javascript:alert(1)' }).properties);
	assert.match(odd, /&lt;b&gt;19 Elizabeth/);
	assert.doesNotMatch(odd, /javascript:/);
	assert.doesNotMatch(html, /summons|\d+ (crash|ticket)/i);
});

const GJ = 'static/data/context/station_houses.geojson';
test('built file: 78 houses, PAD 26d, nothing but the card fields', { skip: !existsSync(GJ) }, () => {
	const fc = JSON.parse(readFileSync(GJ, 'utf8'));
	assert.equal(fc.features.length, 78);
	for (const f of fc.features) assert.deepEqual(Object.keys(f.properties).sort(),
		['address', 'borough', 'checked', 'name', 'page_url', 'precinct', 'source_url']);
	const ref = JSON.parse(readFileSync('../data/reference/nypd_station_houses.json', 'utf8'));
	assert.equal(ref.pad_version, '26d');
});

test('safeUrl: only nyc.gov links reach a card, on the phone card too', () => {
	assert.equal(SH.safeUrl('https://www.nyc.gov/site/nypd/bureaus/patrol/precincts/19th-precinct.page'), 'https://www.nyc.gov/site/nypd/bureaus/patrol/precincts/19th-precinct.page');
	assert.equal(SH.safeUrl('javascript:alert(1)'), 'https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page');
	assert.equal(SH.safeUrl(undefined), 'https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page');
	const page = readFileSync(new URL('../src/routes/+page.svelte', import.meta.url), 'utf8');
	assert.doesNotMatch(page, /href=\{ovCard\.r\.source_url\}/);
});
