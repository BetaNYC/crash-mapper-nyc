// The top 50 per community board (#83): which picks get a list, and how the file's rows read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { pageSource } from './sample.mjs';
import { readLink } from '../src/lib/state/link.js';
import { areaTitle, boardId, boardPoints, boardRows, coverageLine, ixAreaId, ixFile, ringCard, ringPopup, rowsInside } from '../src/lib/boardix.js';

test('boardId: districts and Joint Interest Areas (parks, airports) both get a list', () => {
	assert.equal(boardId('306'), '306');
	assert.equal(boardId(306), '306');
	assert.equal(boardId('Brooklyn, Community Board 306'), '306'); // chart page key
	assert.equal(boardId('Manhattan, Community Board 164'), '164');
	for (const k of ['318', '503', '164', '226', '355', '480', '595']) assert.equal(boardId(k), k);
	for (const k of ['613', '100', '1306', '', null, 'Brooklyn']) assert.equal(boardId(k), '', String(k));
});

test('areaTitle and coverageLine: parks and airports by name, and an honest sentence', () => {
	const d = { areas: {
		164: { jia: true, name: 'Central Park', corners: 160, crashes: 134, crashes_off_corner: 18 },
		483: { jia: true, name: 'JFK International Airport', corners: 60, crashes: 0, crashes_off_corner: 0 },
		306: { jia: false, corners: 900, crashes: 2000, crashes_off_corner: 40 } } };
	assert.equal(areaTitle(d, '164', 'Manhattan Joint Interest Area (164)'), 'Central Park (Joint Interest Area 164)');
	assert.equal(areaTitle(d, '306', 'Brooklyn 6 (BK06)'), 'Brooklyn 6 (BK06)');
	assert.match(coverageLine(d, '164', 50), /^Central Park: 160 street corners .* 134 crashes .* 18 of them were more than 90 feet/);
	assert.equal(coverageLine(d, '483', 0), 'JFK International Airport: no crash that injured or killed someone was mapped here in these 24 months.');
	assert.equal(coverageLine(d, '306', 50), ''); // a district with a full list needs no sentence
	assert.match(coverageLine(d, '306', 12), /^This area: /);
});

const data = {
	cols: ['cd_rank', 'name', 'crashcount', 'persons_injured', 'lon', 'lat'],
	boards: { 306: [[1, 'BUSH STREET & HAMILTON AVENUE', 21, 30, -74.0, 40.67], [2, 'A & B', 15, 16, -73.99, 40.68]] }
};

test('boardRows: arrays to objects in rank order; unknown board is empty', () => {
	const rows = boardRows(data, '306');
	assert.equal(rows.length, 2);
	assert.deepEqual(rows[0], { cd_rank: 1, name: 'BUSH STREET & HAMILTON AVENUE', crashcount: 21, persons_injured: 30, lon: -74.0, lat: 40.67 });
	assert.deepEqual(boardRows(data, '101'), []);
	assert.deepEqual(boardRows(null, '306'), []);
});

test('boardPoints: one numbered point per intersection', () => {
	const fc = boardPoints(boardRows(data, '306'));
	assert.equal(fc.features.length, 2);
	assert.deepEqual(fc.features[1].geometry.coordinates, [-73.99, 40.68]);
	assert.equal(fc.features[1].properties.rank, 2);
	assert.equal(fc.features[1].properties.crashcount, 15); // #106: the counts ride along for the popup
});

test('ringCard / ringPopup (#106): rank, corner, counts by mode; killed only when someone was', () => {
	const p = boardPoints(boardRows({
		cols: ['cd_rank', 'name', 'crashcount', 'persons_injured', 'persons_killed', 'pedestrians_injured', 'pedestrians_killed',
			'cyclists_injured', 'cyclists_killed', 'motorists_injured', 'motorists_killed', 'lon', 'lat'],
		boards: { 104: [[11, '11 AVENUE & WEST 42 STREET', 12, 14, 1, 5, 1, 2, 0, 6, 0, -74, 40.76], [12, 'A & <B>', 1, 1, 0, 0, 0, 0, 0, 1, 0, -74, 40.7]] }
	}, '104')).features.map((f) => f.properties);
	const c = ringCard(p[0]);
	assert.equal(c.title, '11. 11 AVENUE & WEST 42 STREET');
	assert.deepEqual(c.lines, ['12 crashes that injured or killed someone', '14 injured (5 pedestrians, 2 cyclists, 6 motorists, 1 other)',
		'1 killed (1 pedestrian)']);
	assert.equal(c.note, "Counts are for the list's 24 months, not the dates picked.");
	assert.equal(ringCard(p[0], { window_start: '2024-11-01', window_end: '2026-10-31' }).note,
		'Counts are for November 2024 to October 2026, the months used to build the list, not the dates picked.');
	assert.deepEqual(ringCard(p[1]).lines, ['1 crash that injured or killed someone', '1 injured (1 motorist)']);
	assert.match(ringPopup(p[1]), /<h4>12\. A &amp; &lt;B&gt;<\/h4>/); // names are escaped
});

// The real file, when a build has made it: 59 boards and 12 parks and airports, 0 to 50 rows each,
// ranks 1..n in order, every park and airport named, every one with its coverage.
const real = new URL('../static/data/ix_cd.json', import.meta.url);
test('real data: every board and park has 0 to 50, ranked 1..n by count', { skip: !existsSync(real) }, () => {
	const d = JSON.parse(readFileSync(real, 'utf8'));
	const ids = Object.keys(d.areas);
	assert.equal(ids.length, 71);
	assert.equal(ids.filter((k) => d.areas[k].jia).length, 12);
	for (const k of ids.filter((k) => d.areas[k].jia)) assert.ok(d.areas[k].name, `name for ${k}`);
	for (const id of ids) {
		assert.ok(boardRows(d, id).length <= 50, id);
		assert.ok(d.areas[id].crashes_off_corner <= d.areas[id].crashes, id);
	}
	for (const id of Object.keys(d.boards)) {
		assert.ok(boardId(id), id);
		const rows = boardRows(d, id);
		assert.ok(rows.length >= 1 && rows.length <= 50, id);
		rows.forEach((r, i) => {
			assert.equal(r.cd_rank, i + 1);
			if (i) assert.ok(rows[i - 1].crashcount >= r.crashcount, `${id} rank ${r.cd_rank}`);
			assert.ok(r.persons_injured >= r.pedestrians_injured + r.cyclists_injured + r.motorists_injured);
		});
	}
});

test('#119: rings only with the Top intersections switch, off at first, kept in the link as top=1', () => {
	const page = pageSource();
	assert.match(page, /top: false,/);
	assert.match(page, /board = \$derived\(s\.top && /);
	assert.equal(readLink({ hash: '', search: '' }, '2026-12').top, false);
	assert.equal(readLink({ hash: '#/?top=1', search: '' }, '2026-12').top, true);
	assert.match(readFileSync('src/lib/Filters.svelte', 'utf8'), /role="switch" aria-checked=\{top\}/);
});

test('#121, #130: a 3D button per layout, and every on/off filter button says so to a screen reader', () => {
	const page = pageSource();
	assert.equal((page.match(/class="tilt-btn[^"]*" aria-pressed=\{s\.tilted\}/g) ?? []).length, 2, 'desktop and phone');
	const buttons = readFileSync('src/lib/Filters.svelte', 'utf8').match(/<button class="fbtn[^>]*class:active[^>]*>/g);
	assert.ok(buttons.length >= 6);
	for (const b of buttons) assert.match(b, /aria-(pressed|checked)=/, b);
});

test('#123: each boundary type has its own file, and a chart key finds its area in it', () => {
	assert.equal(ixFile('intersection'), '');
	assert.equal(ixFile('community_board'), 'ix_cd.json');
	assert.equal(ixFile('senate'), 'ix_senate.json');
	assert.equal(ixAreaId('community_board', 'Brooklyn, Community Board 306'), '306');
	assert.equal(ixAreaId('nypd_precinct', 'Queens, NYPD Precinct 114'), '114');
	assert.equal(ixAreaId('city_council', 'City Council 8'), '8');
	assert.equal(ixAreaId('borough', 'Staten Island'), 'Staten Island');
	assert.equal(ixAreaId('neighborhood', 'Astoria (Central)'), 'Astoria (Central)');
	assert.equal(ixAreaId('senate', ''), '');
});

test('#123: the committed lists: every type, ranked 1 to at most 20, most crashes first', () => {
	const ref = new URL('../../data/reference/boundaries_wkb/', import.meta.url);
	const lines = readFileSync(new URL('nyc_highcrash_intersections_areas.csv', ref), 'utf8').trim().split(/\r?\n/);
	assert.match(lines[0], /^geo,area,area_rank,node_id,/);
	const by = {};
	for (const l of lines.slice(1)) { // names have no commas but some areas do (quoted)
		const [, geo, area, rank, rest] = l.match(/^(\w+),("(?:[^"]|"")*"|[^,]*),(\d+),(.*)$/);
		(by[`${geo}|${area}`] ??= []).push([+rank, +rest.match(/,(?:Manhattan|Bronx|Brooklyn|Queens|Staten Island),(\d+),/)[1]]);
	}
	const n = (g) => Object.keys(by).filter((k) => k.startsWith(`${g}|`)).length;
	assert.deepEqual(['borough', 'city_council', 'assembly', 'senate', 'nypd_precinct'].map(n), [5, 51, 65, 28, 78]);
	for (const [k, rows] of Object.entries(by)) {
		assert.ok(rows.length <= 20, k);
		rows.forEach(([r, c], i) => { assert.equal(r, i + 1, k); assert.ok(!i || c <= rows[i - 1][1], k); });
	}
});

test('rowsInside (#124): the worst places in a drawn area, worst first, up to the limit', () => {
	const all = { cols: ['name', 'crashcount', 'lon', 'lat'], rows: [['far', 50, -73, 41], ['a', 9, -74, 40.7], ['b', 7, -74.001, 40.701], ['c', 2, -74.002, 40.702]] };
	const ring = [[-74.01, 40.69], [-73.99, 40.69], [-73.99, 40.71], [-74.01, 40.71]];
	assert.deepEqual(rowsInside(all, ring, 20).map((r) => r.name), ['a', 'b', 'c']);
	assert.deepEqual(rowsInside(all, ring, 2).map((r) => [r.name, r.crashcount]), [['a', 9], ['b', 7]]);
	assert.deepEqual(rowsInside(all, [[0, 0], [1, 0], [1, 1]], 20), []);
});

// Only when the built data is here (not in CI): a district's own top 20 and the all-places file agree.
const DIR = new URL('../static/data/', import.meta.url);
test('ix_all.json agrees with the top 20 lists', { skip: !existsSync(new URL('ix_all.json', DIR)) }, () => {
	const all = JSON.parse(readFileSync(new URL('ix_all.json', DIR))), cc = JSON.parse(readFileSync(new URL('ix_city_council.json', DIR)));
	const seen = new Set(all.rows.map((r) => r.slice(0, 10).join('|')));
	for (const rows of Object.values(cc.boards)) for (const r of rows) assert.ok(seen.has(r.join('|')), r[0]);
	assert.equal(all.window_end, cc.window_end);
});
