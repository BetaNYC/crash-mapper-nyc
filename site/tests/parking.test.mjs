// Illegal parking (311) layer (#36): how it chooses what to draw, chips, sizes, colors, data files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import * as P from '../src/lib/parking.js';
import { bboxWhere, parkingWhere } from './old/layers-sql.js';
import { layerAnswer } from '../src/lib/data/points.js';
import { pointPack } from './sample.mjs';

test('months to load: only the ones the date filter covers and the data has', () => {
	const have = ['2020-01', '2020-02', '2025-12', '2026-01', '2026-02'];
	assert.deepEqual(P.monthsToLoad('2025-12', '2026-01', have), ['2025-12', '2026-01']);
	assert.deepEqual(P.monthsToLoad('2019-01', '2019-12', have), []); // before 311 data starts
	assert.deepEqual(P.monthsToLoad('2019-11', '2020-01', have), ['2020-01']);
});

test('grid cells are CELL_PX wide on screen at the integer zoom, square in NYC', () => {
	const [dx, dy] = P.cellSize(10);
	// 40 px at zoom 10: 40 * 360 / (512 * 1024) degrees = 0.02747 deg = 2747 in lon5 units
	assert.equal(dx, Math.round(((40 * 360) / (512 * 1024)) * 1e5));
	assert.ok(Math.abs(dy / dx - Math.cos((40.7 * Math.PI) / 180)) < 0.01);
	assert.deepEqual(P.cellSize(10.9), P.cellSize(10)); // stable inside a zoom level
	assert.ok(Math.abs(P.cellSize(11)[0] - dx / 2) <= 1); // half as wide one zoom in
});

test('mode: grid zoomed out, chips zoomed in while they fit, grid again (dense) when they do not', () => {
	assert.equal(P.chooseMode({ zoom: 12, areaPicked: false, chips: null }), 'grid');
	assert.equal(P.chooseMode({ zoom: P.CHIP_ZOOM - 0.01, areaPicked: false, chips: 10 }), 'grid');
	assert.equal(P.chooseMode({ zoom: P.CHIP_ZOOM, areaPicked: false, chips: P.CHIP_LIMIT }), 'stacks');
	assert.equal(P.chooseMode({ zoom: 17, areaPicked: false, chips: P.CHIP_LIMIT + 1 }), 'dense');
	// with an area picked, chips start one zoom earlier
	assert.equal(P.chooseMode({ zoom: P.AREA_CHIP_ZOOM, areaPicked: true, chips: 500 }), 'stacks');
	assert.equal(P.chooseMode({ zoom: P.AREA_CHIP_ZOOM - 0.5, areaPicked: true, chips: 500 }), 'grid');
	assert.equal(P.needsChipCount(P.AREA_CHIP_ZOOM, true), true);
	assert.equal(P.needsChipCount(P.AREA_CHIP_ZOOM, false), false);
});

test('stackChips: one chip per report from the bottom, stopping at the cap', () => {
	const fc = P.stackChips([{ lon: -73.9, lat: 40.7, n: 3 }, { lon: -73.8, lat: 40.6, n: P.STACK_CAP + 5 }]);
	assert.deepEqual(fc.features.slice(0, 3).map((f) => f.properties.i), [0, 1, 2]);
	const big = fc.features.filter((f) => f.properties.n === P.STACK_CAP + 5);
	assert.equal(big.length, P.STACK_CAP);
	assert.equal(big.at(-1).properties.i, P.STACK_CAP - 1);
	assert.deepEqual([...new Set(fc.features.map((f) => f.properties.k))], [0, 1]); // which row each chip is
});

test('radius: area grows with the count, from R_MIN to R_MAX', () => {
	assert.equal(P.radius(1, 100), P.R_MIN);
	assert.equal(P.radius(100, 100), P.R_MAX);
	assert.equal(P.radius(5, 1), P.R_MIN); // nothing to scale against
	const r = (n) => P.radius(n, 10001);
	// area (r squared) roughly doubles when the count doubles, once past the minimum
	const a = (n) => (r(n) - P.R_MIN) ** 2;
	assert.ok(Math.abs(a(5001) / a(2501) - 2) < 0.05);
});

test('features: biggest first so small circles draw on top', () => {
	const g = P.gridFeatures([{ lon: 0, lat: 0, n: 2 }, { lon: 1, lat: 1, n: 50 }], 50);
	assert.deepEqual(g.features.map((f) => f.properties.n), [50, 2]);
	assert.equal(g.features[0].properties.r, P.R_MAX);
});

test('the answer key: same dates and area SQL as the crashes, plus the types switched off', () => {
	const p = { startDate: '2025-11', endDate: '2026-10', geo: 'community_board', identifier: '306' };
	const w = parkingWhere(p, []);
	assert.match(w, />= '202511'/);
	assert.match(w, /CAST\(community_board AS INTEGER\) AS VARCHAR\) = '306'/);
	assert.doesNotMatch(w, /descriptor/);
	assert.match(parkingWhere(p, ["Blocked Hydrant", "O'Brien"]), /descriptor NOT IN \('Blocked Hydrant', 'O''Brien'\)/);
	const c = parkingWhere({ ...p, geo: 'custom', identifier: '', lngLats: [[0, 0], [1, 0], [1, 1]] });
	assert.match(c, /IN \(SELECT k FROM parking_custom\)/);
	assert.doesNotMatch(parkingWhere({ ...p, geo: 'citywide', identifier: '' }), /community_board/);
});

test('counting: the crash map\'s dates and area, less the types switched off; a pile lists its types', () => {
	const pack = pointPack([ // lon, lat, board, month, kind, count, address
		[-7399000, 4067000, '306', '2025-12', ['Blocked Hydrant'], 2, '1 A ST'], [-7399000, 4067000, '306', '2026-01', ['Blocked Sidewalk'], 3, '1 A STREET'],
		[-7399000, 4067000, '306', '2026-02', ['Blocked Sidewalk'], 9, ''], [-7395000, 4075000, '105', '2026-01', ['Blocked Hydrant'], 4, '']]);
	const p = { startDate: '2025-11', endDate: '2026-01', geo: 'community_board', identifier: '306' }, box = [[-74, 40.6], [-73.9, 40.8]];
	const ask = (q, off = []) => layerAnswer([pack], { ...p, ...q }, ([k]) => !off.includes(k), P.parkingWords, () => [pack.extra]);
	assert.equal(ask({}).total, 5);
	assert.deepEqual(ask({}).points(box), [{ lat: 40.67, lon: -73.99, n: 5, first: 202512, last: 202601, addr: '1 A STREET', types: 'Blocked Sidewalk: 3; Blocked Hydrant: 2' }]);
	assert.equal(ask({}, ['Blocked Hydrant']).total, 3);
	assert.equal(ask({ geo: 'citywide', identifier: '' }).total, 9);
	assert.equal(ask({ geo: 'custom', identifier: '', lngLats: [[[-73.96, 40.74], [-73.94, 40.74], [-73.95, 40.76]]] }).total, 4);
	assert.deepEqual(ask({ geo: 'citywide', identifier: '' }).chips(box, 3), { points: 2, chips: 6 });
	assert.equal(ask({ geo: 'citywide', identifier: '' }).gridMax([1e6, 1e6]), 9);
	assert.equal(ask({ startDate: '2024-01', endDate: '2024-02' }).total, 0);
});

test('box helpers', () => {
	const b = [[-74, 40.7], [-73.9, 40.8]];
	const pad = P.padBox(b);
	assert.deepEqual(pad.map((c) => c.map((v) => +v.toFixed(3))), [[-74.05, 40.65], [-73.85, 40.85]]);
	assert.ok(P.boxInside(b, pad));
	assert.ok(!P.boxInside(pad, b));
	assert.equal(bboxWhere(b), 'AND lon5 BETWEEN -7400000 AND -7390000 AND lat5 BETWEEN 4070000 AND 4080000');
});

test('status line: plain words, says when dates come before 311 data', () => {
	const base = { firstMonth: '2020-01', shown: 0 };
	assert.match(P.statusLine({ ...base, mode: 'grid', total: 0, startDate: '2015-01', endDate: '2019-12' }), /starts in January 2020/);
	assert.match(P.statusLine({ ...base, mode: 'grid', total: 1234, startDate: '2019-06', endDate: '2020-02' }), /^1,234 reports \(311 data starts in January 2020\)/);
	assert.match(P.statusLine({ ...base, mode: 'stacks', total: 5, startDate: '2026-10', endDate: '2026-10' }), /Each chip is one report/);
	assert.match(P.statusLine({ ...base, mode: 'dense', total: 9000, shown: 4200, startDate: '2020-01', endDate: '2026-10' }), /4,200 spots in view.*pick fewer months/);
	assert.equal(P.monthSpan(202510, 202510), 'October 2025');
	assert.equal(P.monthSpan(202503, 202610), 'March 2025 to October 2026');
});

// ---- colors: WCAG 2.2 SC 1.4.11 asks 3:1 for graphical objects against what is next to them.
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
// OpenFreeMap "positron" (https://tiles.openfreemap.org/styles/positron, read 2026-11-20):
// background rgb(242,243,240), residential rgb(234,234,230), park rgb(230,233,229),
// wood rgb(220,224,220), water rgb(194,200,202), aeroway white.
const BASEMAP = ['#f2f3f0', '#eaeae6', '#e6e9e5', '#dce0dc', '#c2c8ca', '#ffffff'];

test('chip and circle edge colors reach 3:1 on every basemap fill', () => {
	for (const bg of BASEMAP) {
		assert.ok(contrast(P.PARKING_COLOR, bg) >= 3, `chip on ${bg}: ${contrast(P.PARKING_COLOR, bg).toFixed(2)}`);
		assert.ok(contrast(P.CIRCLE_EDGE, bg) >= 3, `circle edge on ${bg}: ${contrast(P.CIRCLE_EDGE, bg).toFixed(2)}`);
	}
});

test('3D discs: every lit face reaches 3:1 on every basemap fill, and the top reads as the chip blue', () => {
	for (const crash of ['#e31a1c', '#fd8d3c', '#fecc5c']) {
		const d = Math.abs(hue(P.DISC_COLOR) - hue(crash));
		assert.ok(Math.min(d, 360 - d) >= 120, `disc hue vs ${crash}: ${d}`);
	}
	const top = P.shade(P.DISC_COLOR, 0.996); // cos 30°: the default light's angle to a flat top
	for (const bg of BASEMAP) {
		assert.ok(contrast(top, bg) >= 3, `disc top ${top} on ${bg}: ${contrast(top, bg).toFixed(2)}`);
		for (const dot of [0, 0.3, 0.575]) { // sides, from facing away to facing the light
			const side = P.shade(P.DISC_COLOR, dot);
			assert.ok(contrast(side, bg) >= 3, `disc side ${side} on ${bg}: ${contrast(side, bg).toFixed(2)}`);
		}
	}
	assert.ok(contrast(top, P.PARKING_COLOR) < 1.1, `top ${top} vs chip ${P.PARKING_COLOR}`);
	// the shade() port, worked by hand from the shader for mid gray (0.502, 3% ambient added):
	// facing away, (0.502 + 0.03) * (1 - 0.5) = 0.266 -> 0x44; facing the light, * max(1 - 0.502 + 0.5, 1) = 1 -> 0x88
	assert.equal(P.shade('#808080', 0), '#444444');
	assert.equal(P.shade('#808080', 1), '#888888');
});

test('tilt: 3D above TILT_ON, flat below TILT_OFF, and no flicker in between', () => {
	assert.equal(P.chipView(0), 'flat');
	assert.equal(P.chipView(P.TILT_ON), '3d');
	assert.equal(P.chipView(60), '3d');
	assert.equal(P.chipView(P.TILT_OFF), 'flat');
	const mid = (P.TILT_ON + P.TILT_OFF) / 2;
	assert.equal(P.chipView(mid, '3d'), '3d'); // tilting back down: stays up until TILT_OFF
	assert.equal(P.chipView(mid, 'flat'), 'flat'); // tilting up: stays flat until TILT_ON
	assert.ok(P.TILT_OFF < P.TILT_ON && P.TILT_ON <= 15);
});

test('discs: sizes follow the zoom, so a tilted column looks about as tall as a flat stack', () => {
	// MapLibre's world is 512 px at zoom 0: at zoom 15 in NYC one pixel is about 1.81 m
	assert.ok(Math.abs(P.metersPerPixel(15) - 1.81) < 0.01);
	assert.ok(Math.abs(P.metersPerPixel(16) * 2 - P.metersPerPixel(15)) < 1e-9);
	const d = P.discSize(16);
	assert.ok(Math.abs(d.r * 2 - 9.05) < 0.1, `disc ${d.r * 2} m across at zoom 16`);
	assert.ok(Math.abs(d.step - (d.h + d.gap)) < 1e-9);
	// a full column in screen pixels: a little taller than SLAM's flat stack, since a tilted map
	// shortens it (sin 55° = 0.82), so on screen they come out about the same
	const columnPx = (P.STACK_CAP * d.step) / P.metersPerPixel(16);
	assert.equal(Math.round(columnPx), P.STACK_CAP * (P.DISC_HEIGHT_PX + P.DISC_GAP_PX));
	const flat = P.STACK_CAP * P.STACK_STEP_PX;
	assert.ok(columnPx >= flat && columnPx * Math.sin((55 * Math.PI) / 180) <= flat * 1.05, `${columnPx} px`);
	assert.ok(P.columnTop(16) > P.STACK_CAP * d.step); // the total sits above the top disc
});

test('discRing: a closed circle of DISC_SIDES points, r meters from the spot', () => {
	const ring = P.discRing(-73.9565, 40.7185, 10);
	assert.equal(ring.length, P.DISC_SIDES + 1);
	assert.deepEqual(ring[0], ring.at(-1));
	const m = (a) => Math.hypot((a[0] + 73.9565) * 111320 * Math.cos((40.7185 * Math.PI) / 180), (a[1] - 40.7185) * 111320);
	for (const pt of ring) assert.ok(Math.abs(m(pt) - 10) < 0.01, `${m(pt)} m`);
});

test('stackDiscs: one disc per report from the street up, gaps between, stopping at the cap', () => {
	const rows = [{ lon: -73.9, lat: 40.7, n: 3 }, { lon: -73.8, lat: 40.6, n: P.STACK_CAP + 5 }];
	const fc = P.stackDiscs(rows, 16);
	assert.equal(fc.features.length, 3 + P.STACK_CAP);
	const col = fc.features.filter((f) => f.properties.k === 1);
	assert.equal(col.length, P.STACK_CAP);
	const { h, step } = P.discSize(16);
	col.forEach((f, i) => {
		assert.equal(f.geometry.type, 'Polygon');
		assert.equal(f.properties.i, i);
		assert.equal(f.properties.n, P.STACK_CAP + 5);
		assert.ok(Math.abs(f.properties.b - i * step) < 0.01);
		assert.ok(Math.abs(f.properties.h - (i * step + h)) < 0.01);
		if (i) assert.ok(f.properties.b > col[i - 1].properties.h); // a gap, so discs read apart
	});
	assert.equal(P.stackDiscs([], 16).features.length, 0);
});

test('parking blue is far in hue from every crash color (red, orange, yellow)', () => {
	for (const crash of ['#e31a1c', '#fd8d3c', '#fecc5c']) {
		const d = Math.abs(hue(P.PARKING_COLOR) - hue(crash));
		assert.ok(Math.min(d, 360 - d) >= 120, `${crash}: ${d}`);
	}
});

// ---- the built data, when present (pipeline/build_parking.py)
const META = 'static/data/parking/meta.json';
test('real data: months and types add up, every listed file exists', { skip: !existsSync(META) }, () => {
	const m = JSON.parse(readFileSync(META, 'utf8'));
	assert.equal(m.months.reduce((a, x) => a + x.complaints, 0), m.complaints);
	assert.equal(m.descriptors.reduce((a, x) => a + x.complaints, 0), m.complaints);
	assert.equal(m.first_month, '2020-01');
	for (const x of m.months) assert.equal(statSync(`static/data/parking/${x.month}.parquet`).size, x.bytes, x.month);
	assert.ok(Math.max(...m.months.map((x) => x.bytes)) < 600e3, 'a month file stays small');
	assert.match(m.source.url, /erm2-nwe9/);
	assert.ok(m.through <= JSON.parse(readFileSync('static/data/meta.json', 'utf8')).max_date.slice(0, 10));
});
