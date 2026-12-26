// Summons piles colored by vehicle group (src/lib/piles.js, src/lib/summons.js GROUPS), #84 #102.
// Ported in part from BikeStat's tests/chips.test.mjs (BetaNYC/bikestat, origin/main 2026-12-06).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageSource } from './sample.mjs';
import { readFileSync, existsSync } from 'node:fs';
import * as PL from '../src/lib/piles.js';
import * as P from '../src/lib/parking.js';
import * as SM from '../src/lib/summons.js';

const ORDER = SM.GROUP_ORDER;

// The busiest point in Noel's screenshot: 6th Ave and W 23rd St, November 2025 to September 2026,
// read with DuckDB from site/static/data/summons/*.parquet on 2026-12-06.
const BIG = { lon: -73.99281, lat: 40.74291, n: 1103, cats: 'CAR/SUV: 1003; EBIKE: 43; BIKE: 28; TRUCK/BUS: 26; ZZZ: 3' };
const MOSTLY_BIKES = { lon: -73.99007, lat: 40.74667, n: 80, cats: 'EBIKE: 53; BIKE: 17; CAR/SUV: 10' };
const SMALL = { lon: -73.995, lat: 40.744, n: 27, cats: 'CAR/SUV: 27' };
const ONE = { lon: -73.996, lat: 40.745, n: 1, cats: 'MOPED: 1' };
const withG = (r) => ({ ...r, g: SM.groupCounts(r.cats) });

test('groups: every NYPD category in the data has a group, and the counts add up', () => {
	assert.deepEqual(SM.groupCounts(BIG.cats), { car: 1003, truck: 26, bike: 28, emob: 43, other: 3 });
	assert.equal(SM.groupOf('MOPED'), 'emob');
	assert.equal(SM.groupOf('MCL'), 'other');
	assert.equal(SM.groupOf('NEW-CODE'), 'other');
	const meta = 'static/data/summons/meta.json';
	if (existsSync(meta)) for (const c of JSON.parse(readFileSync(meta, 'utf8')).categories) assert.ok(ORDER.includes(SM.groupOf(c.category)), c.category);
	for (const r of [BIG, MOSTLY_BIKES, SMALL, ONE]) assert.equal(Object.values(SM.groupCounts(r.cats)).reduce((a, b) => a + b, 0), r.n);
});

test('mixChips: one chip per summons up to the cap, in group order from the bottom', () => {
	assert.deepEqual(PL.mixChips({ emob: 1, car: 2 }, ORDER), ['car', 'car', 'emob']);
	assert.deepEqual(PL.mixChips({}, ORDER), []);
	assert.equal(PL.mixChips({ car: 12 }, ORDER).length, 12);
});

test('mixChips: past the cap, chips in proportion, and a rare group keeps one', () => {
	const m = PL.mixChips(SM.groupCounts(BIG.cats), ORDER);
	assert.equal(m.length, P.STACK_CAP);
	for (const g of ORDER) assert.ok(m.includes(g), `${g} keeps a chip`);
	assert.ok(m.filter((x) => x === 'car').length >= 7);
	const b = PL.mixChips(SM.groupCounts(MOSTLY_BIKES.cats), ORDER);
	assert.ok(b.filter((x) => x === 'emob').length > b.filter((x) => x === 'car').length, 'mostly e-bikes reads as e-bikes');
	assert.deepEqual(b.map((g) => ORDER.indexOf(g)), [...b.map((g) => ORDER.indexOf(g))].sort((x, y) => x - y));
});

test('flat: every point drawn, chips = min(n, cap), each with its group', () => {
	const rows = [BIG, MOSTLY_BIKES, SMALL, ONE].map(withG);
	const fc = PL.stackChips(rows, ORDER);
	for (const [k, r] of rows.entries()) {
		const mine = fc.features.filter((f) => f.properties.k === k);
		assert.equal(mine.length, Math.min(r.n, P.STACK_CAP), `row ${k}`);
		assert.deepEqual(mine.map((f) => f.properties.i), mine.map((_, i) => i));
		for (const f of mine) assert.ok(ORDER.includes(f.properties.g));
	}
	assert.equal(PL.labelFeatures(rows).features.length, rows.length);
});

test('3D: columns as tall as their count, scaled so the tallest fits, segments by group, rims', () => {
	const rows = [BIG, SMALL, ONE].map(withG);
	const z = 17;
	const mpp = P.metersPerPixel(z);
	const c = PL.stackColumns(rows, z, { order: ORDER, sides: 4 });
	assert.equal(c.scaled, true);
	const top = (k) => Math.max(...c.fc.features.filter((f) => f.properties.k === k).map((f) => f.properties.h));
	// 1,103 stands MAX_COLUMN_PX tall; 27 stands 27/1103 of that, not the same 12 discs as before
	assert.ok(Math.abs(top(0) / mpp - PL.MAX_COLUMN_PX) < 1, `${top(0) / mpp} px`);
	assert.ok(Math.abs(top(1) / top(0) - 27 / 1103) < 0.01);
	// one summons still shows: at least MIN_COLUMN_PX
	assert.ok(top(2) / mpp >= PL.MIN_COLUMN_PX - 0.01);
	// the big column: one solid segment per group present, bottom up, touching, in order
	const segs = c.fc.features.filter((f) => f.properties.k === 0 && !f.properties.rim);
	assert.deepEqual(segs.map((f) => f.properties.g), ['car', 'truck', 'bike', 'emob', 'other']);
	for (let i = 1; i < segs.length; i++) assert.ok(Math.abs(segs[i].properties.b - segs[i - 1].properties.h) <= 0.02);
	// car is 1003/1103 of the height
	assert.ok(Math.abs((segs[0].properties.h - segs[0].properties.b) / top(0) - 1003 / 1103) < 0.01);
	// a rim on every disc and segment, over its top edge
	const rims = c.fc.features.filter((f) => f.properties.rim);
	assert.equal(rims.length, c.fc.features.length / 2);
	for (const r of rims) assert.equal(r.geometry.coordinates.length, 2, 'a ring with a hole');
	// the labels sit just over each column
	assert.ok(c.tops[0] > top(0) && c.tops[1] > top(1));
	assert.ok(c.fc.features.every((f) => f.geometry.coordinates[0].length === 5), 'square columns');
});

test('3D: when no pile is scaled down, a small pile is one disc per summons with gaps', () => {
	const rows = [withG({ ...SMALL, n: 5, cats: 'CAR/SUV: 3; EBIKE: 2' })];
	const c = PL.stackColumns(rows, 17, { order: ORDER, rim: null });
	assert.equal(c.scaled, false);
	const d = c.fc.features;
	assert.equal(d.length, 5);
	assert.deepEqual(d.map((f) => f.properties.g), ['car', 'car', 'car', 'emob', 'emob']);
	for (let i = 1; i < d.length; i++) assert.ok(d[i].properties.b > d[i - 1].properties.h, 'a gap between discs');
	// a pile over the cap, nothing scaled: the column is still its full count tall
	const big = PL.stackColumns([withG({ ...SMALL, n: 20, cats: 'CAR/SUV: 20' })], 17, { order: ORDER, rim: null, maxPx: 10000 });
	assert.equal(big.fc.features.length, 1);
	assert.ok(Math.abs(big.fc.features[0].properties.h - 20 * P.discSize(17).step) < 0.05);
});

test('3D: side by side moves the column east by the given pixels', () => {
	const rows = [withG(ONE)];
	const a = PL.stackColumns(rows, 16, { order: ORDER, rim: null }).fc.features[0].geometry.coordinates[0][0];
	const b = PL.stackColumns(rows, 16, { order: ORDER, rim: null, dxPx: 7 }).fc.features[0].geometry.coordinates[0][0];
	const meters = (b[0] - a[0]) * 111320 * Math.cos((40.7 * Math.PI) / 180);
	assert.ok(Math.abs(meters - 7 * P.metersPerPixel(16)) < 0.01);
});

// ---- colors (WCAG 2.2 SC 1.4.11: 3:1 for graphical objects), as BikeStat's chips.test.mjs
const lin = (hex) => hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const lum = (hex) => { const [r, g, b] = lin(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// Machado, Oliveira and Fernandes (2009), severity 1.0, on linear sRGB; CIE76 in CIELAB (D65).
const CVD = { normal: null,
	deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
	protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]] };
const lab = ([r, g, b]) => {
	const X = 0.4124 * r + 0.3576 * g + 0.1805 * b, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
	const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
	const [fx, fy, fz] = [f(X / 0.95047), f(Y), f(Z / 1.08883)];
	return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};
const sim = (hex, m) => { const l = lin(hex); return m ? m.map((row) => Math.min(1, Math.max(0, row[0] * l[0] + row[1] * l[1] + row[2] * l[2]))) : l; };
const dE = (a, b, m) => { const [x, y] = [lab(sim(a, m)), lab(sim(b, m))]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const hsl = (hex) => {
	const [r, g, b] = hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255);
	const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
	if (!d) return { h: 0, s: 0 };
	const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return { h: (h * 60 + 360) % 360, s: d / (1 - Math.abs(mx + mn - 1)) };
};
// The basemap fills under the points (tests/parking.test.mjs, OpenFreeMap positron, 2026-11-20).
const BASEMAP = ['#f2f3f0', '#eaeae6', '#e6e9e5', '#dce0dc', '#c2c8ca', '#ffffff'];
const CRASH = { fatality: '#e31a1c', injury: '#fd8d3c', none: '#fecc5c' };

test('chip colors: the dark outline carries 3:1 on every fill, and each fill stands off its outline', () => {
	for (const bg of BASEMAP) assert.ok(contrast(SM.EDGE, bg) >= 3, `outline on ${bg}`);
	for (const g of SM.GROUPS) assert.ok(contrast(g.color, SM.EDGE) >= 3, `${g.key} fill vs its outline: ${contrast(g.color, SM.EDGE).toFixed(2)}`);
});

test('chip colors: every pair apart in normal vision, deuteranopia and protanopia, and apart from crashes and parking', () => {
	for (const [i, a] of SM.GROUPS.entries()) {
		for (const b of SM.GROUPS.slice(i + 1)) for (const [name, m] of Object.entries(CVD)) {
			const d = dE(a.color, b.color, m);
			assert.ok(d >= 15, `${a.key} vs ${b.key}, ${name}: deltaE ${d.toFixed(1)}`);
		}
		for (const [k, c] of Object.entries({ ...CRASH, parking: P.PARKING_COLOR })) for (const [name, m] of Object.entries(CVD)) {
			const d = dE(a.color, c, m);
			assert.ok(d >= 15, `${a.key} vs ${k}, ${name}: deltaE ${d.toFixed(1)}`);
		}
		// no red, orange or yellow: those are the crash dots
		const { h, s } = hsl(a.color);
		assert.ok(s < 0.2 || (h >= 70 && h <= 330), `${a.key} ${a.color} hue ${h.toFixed(0)}`);
	}
});

test('3D colors: every lit face reaches 3:1 on the basemap by itself or against the dark rim', () => {
	const rim = P.shade(SM.EDGE, 0.996);
	for (const bg of BASEMAP) assert.ok(contrast(rim, bg) >= 3, `rim on ${bg}`);
	for (const g of SM.GROUPS) for (const bg of BASEMAP) for (const dot of [0.996, 0, 0.3, 0.575]) {
		const face = P.shade(g.color, dot);
		assert.ok(contrast(face, bg) >= 3 || contrast(face, rim) >= 3, `${g.key} face ${face} (light ${dot}) on ${bg}`);
	}
});

test('wiring: the summons layer passes its groups; colors come from one place', () => {
	const page = pageSource();
	assert.match(page, /groups: \{ order: SM\.GROUP_ORDER, color: SM\.groupColor, rowGroups: \(r\) => SM\.groupCounts\(r\.cats\) \}/);
	assert.match(page, /each SM\.GROUPS as g/, 'the map legend shows the chip colors');
	const filters = readFileSync('src/lib/Filters.svelte', 'utf8');
	assert.match(filters, /each SM\.GROUPS as g/);
	const overlay = readFileSync('src/lib/layers/overlay.svelte.js', 'utf8');
	// every overlay's 3D label sits on its own column's top (parking too, since the shared scale)
	assert.match(overlay, /'symbol-height-offset': \['coalesce', \['get', 'top'\], 0\]/);
	assert.match(overlay, /\['concat', id\('square-'\), \['get', 'g'\]\]/);
	assert.doesNotMatch(readFileSync('src/lib/piles.js', 'utf8'), /mid-?block/i);
});

// ---- one shared height scale in 3D (Noel, 2026-12-06)
const colTop = (fc, k) => Math.max(...fc.features.filter((f) => f.properties.k === k).map((f) => f.properties.h));

test('shared scale: sharedMax is the tallest pile across every overlay; empty overlays count 0', () => {
	assert.equal(PL.sharedMax([]), 0);
	assert.equal(PL.sharedMax([[], []]), 0);
	assert.equal(PL.sharedMax([[{ n: 3 }, { n: 40 }], [], [{ n: 872 }, { n: 1 }]]), 872);
});

test('shared scale: same meters per item in every overlay, so equal counts stand equally tall', () => {
	const zoom = 17;
	const summons = [{ lon: -73.9927, lat: 40.7428, n: 872, g: { car: 872 } }, { lon: -73.993, lat: 40.743, n: 50, g: { car: 50 } }];
	const injuries = [{ lon: -73.9928, lat: 40.7429, n: 50, g: { ped_i: 50 } }, { lon: -73.9929, lat: 40.7431, n: 1, g: { ped_i: 1 } }];
	const parking = [{ lon: -73.9926, lat: 40.7427, n: 50, g: { _: 50 } }];
	const maxN = PL.sharedMax([summons, injuries, parking]);
	const a = PL.stackColumns(summons, zoom, { order: ['car'], maxN });
	const b = PL.stackColumns(injuries, zoom, { order: ['ped_i'], maxN });
	const c = PL.stackColumns(parking, zoom, { order: ['_'], maxN });
	assert.equal(a.unit, b.unit);
	assert.equal(a.unit, c.unit);
	assert.ok(a.scaled && b.scaled && c.scaled, 'every overlay scaled by the 872 pile, not only its own');
	// 50 summonses, 50 people, 50 reports: one height
	assert.equal(colTop(a.fc, 1), colTop(b.fc, 0));
	assert.equal(colTop(a.fc, 1), colTop(c.fc, 0));
	// alone, the injury overlay would have scaled to its own 50: taller
	const alone = PL.stackColumns(injuries, zoom, { order: ['ped_i'] });
	assert.ok(colTop(alone.fc, 0) > colTop(b.fc, 0));
	// the tallest column is at most MAX_COLUMN_PX
	const mpp = P.metersPerPixel(zoom);
	assert.ok(colTop(a.fc, 0) / mpp <= PL.MAX_COLUMN_PX + 0.01);
});

test('shared scale: a 1-item pile next to an 872-item column still shows (MIN_COLUMN_PX, at least 4 px)', () => {
	const zoom = 17, mpp = P.metersPerPixel(zoom);
	const one = [{ lon: -73.9929, lat: 40.7431, n: 1, g: { ped_k: 1 } }];
	const c = PL.stackColumns(one, zoom, { order: ['ped_k'], maxN: 872 });
	assert.ok(PL.MIN_COLUMN_PX >= 4);
	assert.ok(colTop(c.fc, 0) / mpp >= PL.MIN_COLUMN_PX - 0.01);
	// and its label height sits above that column
	assert.ok(c.tops[0] > colTop(c.fc, 0));
});

test('shared scale: wiring: every overlay draws 3D through stackColumns with the shared max', () => {
	const overlay = readFileSync('src/lib/layers/overlay.svelte.js', 'utf8');
	assert.match(overlay, /PL\.sharedMax\(\[pileRows\(\), \.\.\.dep\.others\(\)\.map\(\(o\) => o\.pileRows\(\)\)\]\)/);
	assert.match(overlay, /PL\.stackColumns\(rws, zoom, \{[^}]*maxN, dash: G\?\.dash \?\? 0, extraR: cfg\.extraR \?\? 0 \}\)/);
	assert.doesNotMatch(overlay, /P\.stackDiscs\(/, 'parking no longer stops at 12 discs in 3D');
	assert.match(overlay, /function rescaleOthers\(\)/);
});

// ---- dashed rims (crash disks, 2026-12-06)
test('dashes: isDash alternates dash and gap around the ring, starting at the top', () => {
	assert.equal(PL.isDash(0, 0), true, 'no dashes: a solid rim');
	const n = PL.DASHES, parts = 2 * n;
	let on = 0;
	for (let j = 0; j < parts; j++) {
		const a = -Math.PI / 2 + ((j + 0.5) / parts) * 2 * Math.PI;
		assert.equal(PL.isDash(a, n), j % 2 === 0, `part ${j}`);
		on += PL.isDash(a, n);
	}
	assert.equal(on, n);
});

test('dashes: diskImage paints a dashed black rim around a solid fill', () => {
	const img = PL.diskImage('#fd8d3c', '#000000', { r: 3.5, edgePx: 1.25, dashes: PL.DASHES, ratio: 4 });
	assert.equal(img.width, img.height);
	assert.equal(img.data.length, img.width * img.height * 4);
	const c = img.width / 2;
	const px = (x, y) => Array.from(img.data.slice((Math.floor(y) * img.width + Math.floor(x)) * 4, (Math.floor(y) * img.width + Math.floor(x)) * 4 + 4));
	assert.deepEqual(px(c, c), [0xfd, 0x8d, 0x3c, 255], 'the middle is the fill');
	assert.equal(px(0, 0)[3], 0, 'corners are see-through');
	// walk the rim: black and fill alternate, DASHES times each
	const rr = (3.5 + 0.625) * 4;
	const seq = [];
	for (let k = 0; k < 360; k++) {
		const a = (k / 360) * 2 * Math.PI;
		const [r, g, b] = px(c + rr * Math.cos(a), c + rr * Math.sin(a));
		const dark = r + g + b < 120;
		if (seq.at(-1) !== dark) seq.push(dark);
	}
	if (seq[0] === seq.at(-1)) seq.pop();
	assert.equal(seq.length, 2 * PL.DASHES, 'dash, gap, dash, gap...');
	// solid: every rim pixel dark
	const solid = PL.diskImage('#fd8d3c', '#000000', { r: 3.5, edgePx: 1.25, dashes: 0, ratio: 4 });
	const sp = (x, y) => solid.data.slice((Math.floor(y) * solid.width + Math.floor(x)) * 4, (Math.floor(y) * solid.width + Math.floor(x)) * 4 + 3).reduce((a, b) => a + b, 0);
	for (let k = 0; k < 36; k++) { const a = (k / 36) * 2 * Math.PI; assert.ok(sp(c + rr * Math.cos(a), c + rr * Math.sin(a)) < 120); }
});

test('dashes: 3D rim is ONE MultiPolygon per disc, DASHES pieces between the radii, closed', () => {
	const lon = -73.9927, lat = 40.7429, rIn = 5, rOut = 6.5;
	const mp = PL.dashRing(lon, lat, rIn, rOut, PL.DASHES);
	assert.equal(mp.length, PL.DASHES);
	const m = (p) => Math.hypot((p[0] - lon) * 111320 * Math.cos((lat * Math.PI) / 180), (p[1] - lat) * 111320);
	for (const [ring] of mp) {
		assert.deepEqual(ring[0], ring.at(-1), 'closed');
		for (const p of ring.slice(0, -1)) { const d = m(p); assert.ok(Math.abs(d - rIn) < 1e-6 || Math.abs(d - rOut) < 1e-6); }
	}
	// in stackColumns: same feature count as solid rims, rims dashed
	const rows = [{ lon, lat, n: 3, g: { c_none: 1, c_inj: 1, c_fat: 1 } }];
	const solid = PL.stackColumns(rows, 17, { order: ['c_none', 'c_inj', 'c_fat'] });
	const dashed = PL.stackColumns(rows, 17, { order: ['c_none', 'c_inj', 'c_fat'], dash: PL.DASHES });
	assert.equal(dashed.fc.features.length, solid.fc.features.length);
	const rims = dashed.fc.features.filter((f) => f.properties.rim);
	assert.equal(rims.length, 3);
	assert.ok(rims.every((f) => f.geometry.type === 'MultiPolygon' && f.geometry.coordinates.length === PL.DASHES));
	// the rim covers the disc's thickness, tops level with the disc
	const discs = dashed.fc.features.filter((f) => !f.properties.rim);
	rims.forEach((r, i) => assert.equal(r.properties.h, discs[i].properties.h));
});
