// Traffic summonses (NYPD) layer (#84): words, filters, SQL, the card, colors, built data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import * as SM from '../src/lib/summons.js';
import * as P from '../src/lib/parking.js';
import * as L from './old/layers-sql.js';
import { layerAnswer } from '../src/lib/data/points.js';
import { pageSource, pointPack } from './sample.mjs';
import CODES from '../src/lib/violation-codes.json' with { type: 'json' };

const alone = SM.codeLabel('NYCTRR', '403A5'); // before the words are here
await SM.loadWords();

const lum = (hex) => {
	const [r, g, b] = hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const hue = (hex) => {
	const [r, g, b] = hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255);
	const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
	const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return (h * 60 + 360) % 360;
};
const BASEMAP = ['#f2f3f0', '#eaeae6', '#e6e9e5', '#dce0dc', '#c2c8ca', '#ffffff']; // parking.test.mjs

test('words: the point note, never "midblock", anywhere in the site code', () => {
	assert.equal(SM.POINT_NOTE, "NYPD's point for the block or corner, not the exact spot.");
	const files = ['src/lib/summons.js', 'src/lib/layers/overlay.svelte.js', 'src/lib/stations.js', 'src/lib/Filters.svelte',
		'src/lib/Modal.svelte'];
	for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /mid-?block/i, f);
	assert.doesNotMatch(pageSource(), /mid-?block/i);
});

test('categories: plain names only where the code says what it is', () => {
	assert.equal(SM.categoryLabel('CAR/SUV'), 'Car or SUV (CAR/SUV)');
	assert.equal(SM.categoryLabel('EBIKE'), 'E-bike (EBIKE)');
	assert.equal(SM.categoryLabel('ZZZ'), 'ZZZ');
	assert.equal(SM.categoryLabel('MCL'), 'MCL');
	assert.deepEqual(SM.onlyThese(['CAR/SUV', 'BIKE', 'EBIKE'], SM.BIKE_TYPES), ['CAR/SUV']);
});

test('law: NYC through 2024 and NYCTRR from 2024 are one law', () => {
	assert.equal(SM.lawGroup('NYCTRR'), 'NYC');
	assert.equal(SM.lawGroup('nyc'), 'NYC');
	assert.equal(SM.lawGroup('VTL'), 'VTL');
	assert.equal(SM.codeLabel('NYCTRR', '403A5'), 'Disobeyed stop sign NYC (403A5, City rule)');
	assert.equal(SM.codeLabel('NYC', '403A5'), SM.codeLabel('NYCTRR', '403A5'));
	assert.equal(alone, '403A5 (City rule)');
	assert.equal(SM.codeLabel('TBTA', '1'), '1 (TBTA)');
	assert.match(L.summonsPointsSQL('TRUE', [[-74, 40.7], [-73.9, 40.8]]), /CASE WHEN chg_law_cd IN \('NYC', 'NYCTRR'\) THEN 'NYC'/);
});

test('#122 codes: words only for that law, the code alone with no match, and About lists them all', () => {
	assert.equal(SM.codeLabel('VTL', '4011AG'), '4011AG (State law)'); // DMV has no 4011AG
	assert.equal(SM.codeLabel('NYC', '1110A'), '1110A (City rule)', 'a State code under City rules gets no State words');
	assert.equal(SM.codeLabel('', ''), '(no code) (law not given)');
	const all = SM.codeList(CODES);
	assert.equal(all[0].name, 'NYS Vehicle and Traffic Law');
	assert.ok(all[0].rows.some(([c, w]) => c === '4011AG' && w === null), 'codes with no words are listed too');
	assert.deepEqual(SM.codeList(CODES, ' 1110a ')[0].rows.map(([c]) => c), ['1110A', '1110AB']);
	assert.ok(SM.codeList(CODES, 'HELMET').length);
	assert.deepEqual(SM.codeList(CODES, 'zzzz'), []);
});

test('where: the crash map\'s dates and area, the categories switched off, the drawn area table', () => {
	const p = { startDate: '2026-01', endDate: '2026-03', geo: 'community_board', identifier: '306' };
	const w = L.summonsWhere(p, ["CAR/SUV", "O'X"]);
	assert.match(w, /community_board/);
	assert.match(w, /veh_category NOT IN \('CAR\/SUV', 'O''X'\)/);
	const c = L.summonsWhere({ ...p, geo: 'custom', identifier: '', lngLats: [[0, 0], [1, 0], [1, 1]] });
	assert.match(c, /IN \(SELECT k FROM summons_custom\)/);
	assert.doesNotMatch(L.summonsWhere({ ...p, geo: 'citywide', identifier: '' }), /community_board/);
});

test('the shared grid and chip SQL reads the summons table, never a plate', () => {
	const box = [[-74, 40.7], [-73.9, 40.8]];
	for (const sql of [L.gridSQL('TRUE', [10, 10], box, 'summons'), L.gridMaxSQL('TRUE', [10, 10], 'summons'),
		L.chipCountSQL('TRUE', box, 12, 'summons'), L.totalSQL('TRUE', 'summons'), L.summonsPointsSQL('TRUE', box)]) {
		assert.match(sql, /FROM summons WHERE/);
		assert.doesNotMatch(sql, /FROM parking|plate|reg_state/);
	}
	assert.match(L.totalSQL('TRUE'), /FROM parking/); // parking keeps its default
});

test('counting: a pile adds up vehicles and codes, NYC and NYCTRR as one law, less the types switched off', () => {
	const pack = pointPack([[-7399000, 4067000, '306', '2024-12', ['CAR/SUV', 'NYC', '403A5'], 2], [-7399000, 4067000, '306', '2025-01', ['CAR/SUV', 'NYCTRR', '403A5'], 3],
		[-7399000, 4067000, '306', '2025-01', ['BIKE', 'VTL', '1110A'], 5], [-7399000, 4067000, '306', '2025-01', ['BIKE', '', ''], 1]]);
	const p = { startDate: '2024-01', endDate: '2025-12', geo: 'community_board', identifier: '306' }, box = [[-74, 40.6], [-73.9, 40.8]];
	const [r] = layerAnswer([pack], p, () => true, SM.summonsWords).points(box);
	assert.deepEqual([r.n, r.first, r.last, r.cats, r.codes], [11, 202412, 202501, 'BIKE: 6; CAR/SUV: 5', 'NYC|403A5: 5; VTL|1110A: 5; |: 1']);
	assert.equal(layerAnswer([pack], p, ([c]) => c !== 'BIKE', SM.summonsWords).total, 5);
	assert.equal(layerAnswer([pack], { ...p, identifier: '105' }, () => true, SM.summonsWords).total, 0);
});

test('card: total, months, by vehicle type, top codes, and the two notes', () => {
	const r = { n: 14, first: 202601, last: 202603, cats: 'CAR/SUV: 10; BIKE: 4',
		codes: 'VTL|1110A: 6; NYC|406B1: 4; VTL|1111D1C: 2; VTL|a: 1; VTL|b: 1' };
	const c = SM.card(r, 3);
	assert.equal(c.line, '14 summonses at this point, January 2026 to March 2026');
	assert.deepEqual(c.cats, ['Car or SUV (CAR/SUV): 10', 'Bicycle (BIKE): 4']);
	assert.deepEqual(c.codes, ['Disobeyed traffic device (1110A, State law): 6', '406B1 (City rule): 4', 'NYC bike/skate red light (1111D1C, State law): 2']);
	assert.equal(c.more, 2);
	assert.deepEqual(c.notes, [SM.POINT_NOTE, SM.RECORD_NOTE]);
	assert.equal(SM.card({ ...r, n: 1 }).line.startsWith('1 summons at'), true);
	const html = SM.popupHTML({ ...r, cats: '<b>: 1' });
	assert.match(html, /&lt;b&gt;/);
	assert.match(html, /modified by BetaNYC/);
});

test('status line: says what the data covers when the dates go past it', () => {
	const base = { mode: 'grid', total: 1200, shown: 0, firstMonth: '2018-01', lastMonth: '2026-09', capNote: 12 };
	assert.match(SM.statusLine({ ...base, startDate: '2026-10', endDate: '2026-11' }), /covers January 2018 to September 2026\. Pick dates/);
	assert.match(SM.statusLine({ ...base, startDate: '2026-08', endDate: '2026-11' }), /^1,200 summonses \(summons data covers January 2018 to September 2026\)/);
	assert.match(SM.statusLine({ ...base, startDate: '2026-08', endDate: '2026-09' }), /^1,200 summonses\. Circles/);
	assert.match(SM.statusLine({ ...base, mode: 'stacks', startDate: '2026-08', endDate: '2026-09' }), /Each square is one summons, colored by vehicle type; a pile stops at 12, its colors in proportion/);
	assert.match(SM.statusLine({ ...base, total: 0, startDate: '2026-08', endDate: '2026-09' }), /^No summonses/);
	// after a new year (#136): months in neither of NYPD's files are not "no summonses"
	const late = { ...base, lastMonth: '2027-03', gone: ['2026-10', '2026-11', '2026-12'] };
	assert.equal(SM.statusLine({ ...late, total: 0, startDate: '2026-11', endDate: '2026-12' }), 'NYPD has not published November 2026 to December 2026 yet, so no summonses show for these dates.');
	assert.match(SM.statusLine({ ...late, startDate: '2026-12', endDate: '2027-01' }), /^1,200 summonses \(NYPD has not published December 2026 yet\)/);
	assert.match(SM.statusLine({ ...late, total: 0, startDate: '2026-12', endDate: '2027-01' }), /^No summonses for these dates, area and vehicle types \(NYPD has not published December 2026 yet\)/);
	assert.match(SM.statusLine({ ...late, startDate: '2027-01', endDate: '2027-02' }), /^1,200 summonses\. /);
});

test('colors: 3:1 on every basemap fill, flat and 3D, and far from the crash colors', () => {
	for (const bg of BASEMAP) {
		assert.ok(contrast(SM.SUMMONS_COLOR, bg) >= 3, `chip on ${bg}`);
		assert.ok(contrast(SM.CIRCLE_EDGE, bg) >= 3, `circle edge on ${bg}`);
		for (const dot of [0, 0.3, 0.575, 0.996]) {
			const face = P.shade(SM.DISC_COLOR, dot);
			assert.ok(contrast(face, bg) >= 3, `disc face ${face} on ${bg}: ${contrast(face, bg).toFixed(2)}`);
		}
	}
	for (const crash of ['#e31a1c', '#fd8d3c', '#fecc5c']) {
		const d = Math.abs(hue(SM.SUMMONS_COLOR) - hue(crash));
		assert.ok(Math.min(d, 360 - d) >= 120, `${crash}: ${d}`);
	}
	// Against parking: not by color alone (both are dark and cool), so the shape differs too
	// (square chips and columns), and when both are on the piles stand side by side.
	const d = Math.abs(hue(SM.SUMMONS_COLOR) - hue(P.PARKING_COLOR));
	assert.ok(d >= 25, `hue apart from the parking blue: ${d}`);
	const sq = P.discRing(-73.9, 40.7, 10, 4);
	assert.equal(sq.length, 5);
	assert.ok(Math.abs(sq[0][1] - sq[1][1]) < 1e-9, 'square, not a diamond: its top side runs east-west');
});

test('side by side: discs move east or west by the given pixels', () => {
	const rows = [{ lon: -73.9, lat: 40.7, n: 1 }];
	const mid = P.stackDiscs(rows, 16).features[0].geometry.coordinates[0];
	const right = P.stackDiscs(rows, 16, 12, { dxPx: 7 }).features[0].geometry.coordinates[0];
	const meters = (right[0][0] - mid[0][0]) * 111320 * Math.cos((40.7 * Math.PI) / 180);
	assert.ok(Math.abs(meters - 7 * P.metersPerPixel(16)) < 0.01, `${meters} m`);
	const overlay = readFileSync('src/lib/layers/overlay.svelte.js', 'utf8');
	assert.match(overlay, /side: -1 \| 0 \| 1/);
	const page = pageSource();
	assert.match(page, /key: 'pk'[\s\S]*?shape: 'circle', side: -1/);
	assert.match(page, /key: 'sm'[\s\S]*?shape: 'square', side: 1/);
	assert.match(page, /q\.set\('summons', 'true'\)/);
});

// ---- the built data, when present (pipeline/build_summons.py)
const META = 'static/data/summons/meta.json';
test('real data: months and categories add up, files exist, no plate anywhere', { skip: !existsSync(META) }, () => {
	const m = JSON.parse(readFileSync(META, 'utf8'));
	assert.equal(m.categories.reduce((a, x) => a + x.summonses, 0), m.summonses);
	assert.equal(m.months.reduce((a, x) => a + x.summonses, 0), m.on_map);
	assert.equal(m.on_map + m.not_on_map, m.summonses);
	for (const x of m.months) assert.equal(statSync(`static/data/summons/${x.month}.parquet`).size, x.bytes, x.month);
	assert.ok(m.sources.some((s) => s.id === '57p3-pdcj'));
	assert.equal(m.point_note, SM.POINT_NOTE);
	const text = readFileSync(META, 'utf8');
	assert.doesNotMatch(text, /reg_plate_num|reg_state_cd|midblock/i);
	assert.ok(readdirSync('static/data/summons').every((f) => /^(\d{4}-\d{2}\.parquet|meta\.json)$/.test(f)));
});
