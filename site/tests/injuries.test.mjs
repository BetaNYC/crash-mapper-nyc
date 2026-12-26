// Injury disks demo (2026-12-06): one disk per person injured or killed, beside the summons pile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as IJ from '../src/lib/injuries.js';
import * as L from './old/layers-sql.js';
import { injuryAnswer } from '../src/lib/data/points.js';
import { crashPack, pageSource } from './sample.mjs';
import { readLink } from '../src/lib/state/link.js';
import * as PL from '../src/lib/piles.js';
import * as P from '../src/lib/parking.js';
import * as SM from '../src/lib/summons.js';

const ALL = { injury: { cyclist: true, motorist: true, pedestrian: true }, fatality: { cyclist: true, motorist: true, pedestrian: true } };

test('person types: the buttons pick the groups; Unknown only when all three of a harm are on', () => {
	assert.deepEqual(IJ.groupsOn(ALL), IJ.GROUP_ORDER);
	const noPedKilled = { injury: ALL.injury, fatality: { ...ALL.fatality, pedestrian: false } };
	assert.deepEqual(IJ.groupsOn(noPedKilled), ['ped_i', 'cyc_i', 'mot_i', 'unk_i', 'cyc_k', 'mot_k']);
	const v = L.viewSQL(noPedKilled);
	assert.match(v, /CAST\(0 AS INTEGER\) AS ped_k/);
	assert.match(v, /CAST\(0 AS INTEGER\) AS unk_k/);
	assert.match(v, /COALESCE\(number_of_cyclist_killed, 0\) AS INTEGER\) AS cyc_k/);
	assert.doesNotMatch(v.split('AS unk_k,')[1], /pedestrian_killed/, '`n` leaves out what is off');
	const w = L.injuriesWhere({ startDate: '2026-01', endDate: '2026-09', geo: 'citywide', identifier: '', filterType: { ...ALL, noInjuryFatality: false },
		filterVehicle: { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true } });
	assert.match(w, /AND n > 0/);
	assert.match(w, /number_of_persons_injured > 0 OR number_of_persons_killed > 0/, 'the crash dots\' own filter');
});

test('counting: only the people the buttons pick, from the crashes the dots show; two crashes a hair apart are one pile', () => {
	const pack = crashPack([ // eight counts: persons, pedestrians, cyclists, motorists; injured, killed
		{ lon: -73.99, lat: 40.7, month: '2026-01', harm: [3, 1, 1, 0, 1, 0, 0, 1] }, { lon: -73.990001, lat: 40.7, month: '2026-03', harm: [1, 0, 0, 0, 1, 0, 0, 0] },
		{ lon: -73.95, lat: 40.7, month: '2026-01', harm: [1, 0, 0, 0, 0, 0, 1, 0] }, { lon: null, lat: null, month: '2026-01', harm: [1, 0, 1, 0, 0, 0, 0, 0] }]);
	const p = { startDate: '2026-01', endDate: '2026-09', geo: 'citywide', identifier: '', filterType: { ...ALL, noInjuryFatality: false }, filterVehicle: {} }, box = [[-74, 40.6], [-73.98, 40.8]];
	const all = injuryAnswer([pack], p);
	assert.equal(all.total, 6, 'a crash with no place has no disk');
	assert.deepEqual(all.points(box), [{ lat: 40.7, lon: -73.99, n: 5, crashes: 2, first: 202601, last: 202603, ped_i: 1, cyc_i: 2, mot_i: 0, unk_i: 1, ped_k: 0, cyc_k: 0, mot_k: 1, unk_k: 0 }]);
	const bikes = injuryAnswer([pack], { ...p, filterType: { injury: { cyclist: true, motorist: false, pedestrian: false }, fatality: { cyclist: false, motorist: false, pedestrian: false } } });
	assert.deepEqual([bikes.total, bikes.points(box)[0].ped_i], [2, 0]);
});

test('piles: one disk per person, deaths on top, counts on the card', () => {
	const r = { lat: 40.74, lon: -73.99, n: 6, crashes: 3, first: 202601, last: 202605, ped_i: 2, cyc_i: 1, mot_i: 1, unk_i: 0, ped_k: 1, cyc_k: 0, mot_k: 0, unk_k: 1 };
	const g = IJ.rowGroups(r);
	assert.deepEqual(PL.mixChips(g, IJ.GROUP_ORDER), ['ped_i', 'ped_i', 'cyc_i', 'mot_i', 'ped_k', 'unk_k']);
	const c = IJ.card(r);
	assert.equal(c.line, '6 people hurt or killed in 3 crashes at this point, January 2026 to May 2026');
	assert.deepEqual(c.rows, ['Pedestrian: 2 injured, 1 killed', 'Cyclist: 1 injured', 'Motorist: 1 injured', 'Unknown: 1 killed']);
	assert.equal(c.killed, 2);
	assert.match(IJ.popupHTML(r), /h9gi-nx95/);
	// past the cap, a death keeps its disk
	const big = { ...r, n: 40, ped_i: 38, cyc_i: 0, mot_i: 0, unk_i: 0, ped_k: 1, unk_k: 1 };
	const chips = PL.mixChips(IJ.rowGroups(big), IJ.GROUP_ORDER);
	assert.equal(chips.length, P.STACK_CAP);
	assert.deepEqual(chips.slice(-2), ['ped_k', 'unk_k']);
});

test('side by side: two piles at -4.5 and +4.5, three at -9, 0, +9, injuries next to summons', () => {
	assert.equal(PL.sideOffset(4.5, 0, [0]), 0);
	assert.equal(PL.sideOffset(4.5, 0, [0, 1]), -4.5);
	assert.equal(PL.sideOffset(4.5, 1, [0, 1]), 4.5);
	assert.equal(PL.sideOffset(4.5, -1, [-1, 1]), -4.5, 'parking and summons as before');
	assert.deepEqual([-1, 0, 1].map((s) => PL.sideOffset(4.5, s, [-1, 0, 1])), [-9, 0, 9]);
});

// ---- colors, the same checks as the summons chips (piles.test.mjs)
const lin = (hex) => hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const lum = (hex) => { const [r, g, b] = lin(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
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
const OTHERS = { parking: P.PARKING_COLOR, ...Object.fromEntries(SM.GROUPS.map((g) => [`summons ${g.key}`, g.color])) };

test('#118 disk colors: everyone injured is one orange, apart from deaths, parking and summons, for every viewer', () => {
	assert.ok(IJ.GROUPS.filter((g) => !g.killed).every((g) => g.color === IJ.INJ_COLOR));
	for (const [name, m] of Object.entries(CVD)) {
		const d = dE(IJ.INJ_COLOR, IJ.KILLED_COLOR, m);
		assert.ok(d >= 18, `injured vs killed, ${name}: ${d.toFixed(1)}`);
		for (const [k, c] of Object.entries(OTHERS)) assert.ok(dE(IJ.INJ_COLOR, c, m) >= 15, `injured vs ${k}, ${name}: ${dE(IJ.INJ_COLOR, c, m).toFixed(1)}`);
	}
});

test('#118 deaths are the crash dots\' red, injuries their orange; the big circles are orange too', () => {
	const css = readFileSync('src/app.css', 'utf8'), page = pageSource();
	const v = (name) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))[1];
	assert.equal(IJ.KILLED_COLOR, v('orange-red'));
	assert.equal(IJ.INJ_COLOR, v('orange'));
	assert.match(page, new RegExp(`FATALITY = '${IJ.KILLED_COLOR}'`));
	assert.match(page, new RegExp(`INJURY = '${IJ.INJ_COLOR}'`));
	assert.ok(IJ.GROUPS.filter((g) => g.killed).every((g) => g.color === IJ.KILLED_COLOR));
});

test('#110: the fatality red is red, not orange-red', () => {
	const { h } = hsl(IJ.KILLED_COLOR);
	assert.ok(h >= 350 || h <= 5, `fatality hue ${h.toFixed(0)}: red, not orange-red (#f03b20 was 8)`);
});

test('#118 marks: each person type has its own, in ink that reads on its fill, and it is drawn', () => {
	assert.equal(new Set(IJ.TYPES.map((t) => t.mark)).size, IJ.TYPES.length);
	for (const g of IJ.GROUPS) {
		assert.ok(contrast(g.color, g.ink) >= 3, `${g.key} mark on its fill: ${contrast(g.color, g.ink).toFixed(2)}`);
		const st = IJ.chipStyle(g.key);
		const px = (o) => Buffer.from(PL.diskImage(st.fill, st.edge, o).data).toString('hex');
		assert.equal(px(st) === px({ ...st, mark: '' }), !g.mark, `${g.key} mark shows`);
	}
});

test('words: never "midblock"; the honest point note and the source in the card', () => {
	for (const f of ['src/lib/injuries.js', 'src/lib/piles.js', 'src/lib/Filters.svelte'])
		assert.doesNotMatch(readFileSync(f, 'utf8'), /mid-?block/i, f);
	assert.doesNotMatch(pageSource(), /mid-?block/i);
	assert.match(IJ.POINT_NOTE, /Crash points are where NYPD placed the crash/);
	assert.match(IJ.SOURCE_LINE, /NYPD Motor Vehicle Collisions – Crashes \(h9gi-nx95\), NYC Open Data/);
	const page = pageSource();
	assert.match(page, /if \(disks\) q\.set\('inj', '1'\)/, 'kept in the share link');
	assert.equal(readLink({ hash: '#/?inj=1', search: '' }, '2026-12').disks, true);
});

// ---- disks replace the crash dots (Noel, 2026-12-06)
test('dots: disks on hide the crash circles; disks off bring them back', () => {
	assert.equal(IJ.crashDotsVisibility(true), 'none');
	assert.equal(IJ.crashDotsVisibility(false), 'visible');
});

test('dots: wiring: the disks toggle sets the crash layer from crashDotsVisibility; the stats bar is not touched', () => {
	const page = pageSource();
	assert.match(page, /if \(kind === 'ij'\) dots\.show\(map, crashDotsVisibility\(on\)\)/);
	assert.match(page, /setLayoutProperty\(LAYER, 'visibility', visibility\)/);
	// the disks follow the crash-type buttons: they count from the map's own filters (counted below)
	assert.match(page, /open: openInjuries/);
	assert.doesNotMatch(page, /<Stats(Bar)?\b[^\n]*ij\./, 'the stats bar does not read the disks');
});

test('switch: "Show as disks" sits in Filter by Crash Type, after the type buttons, and nowhere else', () => {
	const filters = readFileSync('src/lib/Filters.svelte', 'utf8');
	const crashType = filters.indexOf('<summary>Filter by Crash Type</summary>');
	const vehicles = filters.indexOf('<summary>Filter by Vehicle Type Involved</summary>');
	const sw = filters.indexOf('Show as disks');
	assert.ok(crashType > 0 && sw > crashType && sw < vehicles);
	assert.equal(filters.match(/oninjuries/g).length, 3, 'one switch (plus the prop and its default)');
	assert.doesNotMatch(filters, /<summary>Injuries &amp; Deaths/);
	assert.match(filters, /class="fbtn pk-switch ij-switch" class:active=\{ij\.on\} role="switch" aria-checked=\{ij\.on\}/);
	// the section opens on a phone (folded) when the disks turn on
	assert.match(filters, /<details class="acc" \{@attach section\(\(\) => ij\.on\)\}>\s*<summary>Filter by Crash Type/);
});

test('tap: the page opens the nearest pile of any layer, not the first layer it asks', () => {
	const page = pageSource();
	assert.match(page, /all\.map\(\(o\) => \(\{ o, d: o\.distance\(e\) \}\)\)/);
	assert.doesNotMatch(page, /sm\.click\(e\) \|\| ij\.click\(e\)/);
});

test('#118 one count: a disk is a person; the crashes / people choice is gone; old injc= links still open', () => {
	const page = pageSource();
	const filters = readFileSync('src/lib/Filters.svelte', 'utf8');
	assert.match(page, /shape: 'disk'/);
	assert.doesNotMatch(page.replace('Ignored on purpose: injc, sh, utm_', ''), /injc|ijCount/);
	assert.doesNotMatch(filters, /people hurt<|ijCount/);
	for (const f of [page, filters]) assert.match(f, /each IJ\.TYPES as t[\s\S]{0,120}\{t\.mark\}/, 'the legend shows the marks');
});

test('injury disks are EXTRA_R px more in radius than the other piles, flat and in 3D', async () => {
	const { CHIP_RADIUS, metersPerPixel } = await import('../src/lib/parking.js');
	assert.equal(IJ.chipStyle('ped_i').r, CHIP_RADIUS + IJ.EXTRA_R);
	const row = { lon: -73.99, lat: 40.7, n: 1, g: { ped_i: 1 } };
	const wide = (o) => { // px across, east to west
		const x = PL.stackColumns([row], 17, { order: IJ.GROUP_ORDER, rim: null, ...o }).fc.features[0].geometry.coordinates[0].map((p) => p[0]);
		return ((Math.max(...x) - Math.min(...x)) * 111320 * Math.cos((40.7 * Math.PI) / 180)) / metersPerPixel(17);
	};
	assert.ok(Math.abs(wide({ extraR: IJ.EXTRA_R }) - wide({}) - 2 * IJ.EXTRA_R) < 0.01);
});
