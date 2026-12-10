// Injury disks demo (2026-12-06): one disk per person injured or killed, beside the summons pile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as IJ from '../src/lib/injuries.js';
import * as PL from '../src/lib/piles.js';
import * as P from '../src/lib/parking.js';
import * as SM from '../src/lib/summons.js';

const ALL = { injury: { cyclist: true, motorist: true, pedestrian: true }, fatality: { cyclist: true, motorist: true, pedestrian: true } };

test('person types: the buttons pick the groups; Unknown only when all three of a harm are on', () => {
	assert.deepEqual(IJ.groupsOn(ALL), IJ.GROUP_ORDER);
	const noPedKilled = { injury: ALL.injury, fatality: { ...ALL.fatality, pedestrian: false } };
	assert.deepEqual(IJ.groupsOn(noPedKilled), ['ped_i', 'cyc_i', 'mot_i', 'unk_i', 'cyc_k', 'mot_k']);
	const v = IJ.viewSQL(noPedKilled, 'people');
	assert.match(v, /CAST\(0 AS INTEGER\) AS ped_k/);
	assert.match(v, /CAST\(0 AS INTEGER\) AS unk_k/);
	assert.match(v, /COALESCE\(number_of_cyclist_killed, 0\) AS INTEGER\) AS cyc_k/);
	assert.doesNotMatch(v.split('AS c_fat,')[1].split('AS n')[0], /pedestrian_killed/, '`n` leaves out what is off');
	const w = IJ.injuriesWhere({ startDate: '2026-01', endDate: '2026-09', geo: 'citywide', identifier: '', filterType: { ...ALL, noInjuryFatality: false },
		filterVehicle: { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true } });
	assert.match(w, /AND n > 0/);
	assert.match(w, /number_of_persons_injured > 0 OR number_of_persons_killed > 0/, 'the crash dots\' own filter');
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
const BASEMAP = ['#f2f3f0', '#eaeae6', '#e6e9e5', '#dce0dc', '#c2c8ca', '#ffffff'];
const OTHERS = { fatality: '#e31a1c', injury: '#fd8d3c', none: '#fecc5c', parking: P.PARKING_COLOR, ...Object.fromEntries(SM.GROUPS.map((g) => [`summons ${g.key}`, g.color])) };

test('disk colors: injured apart from each other, killed apart from each other and from injured, all apart from crashes, parking and summons', () => {
	const inj = IJ.TYPES.map((t) => t.color), dead = IJ.TYPES.map((t) => t.dark);
	for (const [name, m] of Object.entries(CVD)) {
		for (let i = 0; i < 4; i++) {
			for (let j = i + 1; j < 4; j++) {
				assert.ok(dE(inj[i], inj[j], m) >= 15, `injured ${i} vs ${j}, ${name}`);
				assert.ok(dE(dead[i], dead[j], m) >= 10, `killed ${i} vs ${j}, ${name}: ${dE(dead[i], dead[j], m).toFixed(1)}`);
			}
			assert.ok(dE(inj[i], dead[i], m) >= 20, `${IJ.TYPES[i].key} injured vs killed, ${name}`);
			for (const [k, c] of Object.entries(OTHERS)) assert.ok(dE(inj[i], c, m) >= 15, `${IJ.TYPES[i].key} vs ${k}, ${name}: ${dE(inj[i], c, m).toFixed(1)}`);
		}
	}
	for (const c of [...inj, ...dead]) { const { h, s } = hsl(c); assert.ok(s < 0.2 || (h >= 70 && h <= 330), `${c}: no red, orange or yellow fill`); }
});

test('#110: the fatality red is red, not orange-red, and stands apart from the injury orange for every viewer', () => {
	const { h } = hsl(IJ.CRASH_COLORS.fatality);
	assert.ok(h >= 350 || h <= 5, `fatality hue ${h.toFixed(0)}: red, not orange-red (#f03b20 was 8)`);
	for (const [name, m] of Object.entries(CVD)) {
		const d = dE(IJ.CRASH_COLORS.fatality, IJ.CRASH_COLORS.injury, m);
		assert.ok(d >= 18, `fatality vs injury, ${name}: ${d.toFixed(1)} (#f03b20 was 14.0 for deuteranopia)`);
	}
});

test('disk contrast: injured fills stand off their dark outline; killed fills and the red rim reach 3:1 on the basemap', () => {
	for (const t of IJ.TYPES) assert.ok(contrast(t.color, IJ.EDGE) >= 3, `${t.key} vs outline`);
	for (const bg of BASEMAP) {
		assert.ok(contrast(IJ.EDGE, bg) >= 3, `outline on ${bg}`);
		for (const t of IJ.TYPES) assert.ok(contrast(t.dark, bg) >= 3, `${t.key} killed on ${bg}: ${contrast(t.dark, bg).toFixed(2)}`);
		assert.ok(contrast(IJ.DEATH_RIM, bg) >= 3, `red rim on ${bg}`);
	}
	for (const g of IJ.GROUPS) assert.equal(IJ.groupEdge(g.key), g.killed ? IJ.DEATH_RIM : IJ.EDGE);
});

test('words: never "midblock"; the honest point note and the source in the card', () => {
	for (const f of ['src/lib/injuries.js', 'src/lib/piles.js', 'src/lib/Filters.svelte', 'src/routes/+page.svelte'])
		assert.doesNotMatch(readFileSync(f, 'utf8'), /mid-?block/i, f);
	assert.match(IJ.POINT_NOTE, /Crash points are where NYPD placed the crash/);
	assert.match(IJ.SOURCE_LINE, /NYPD Motor Vehicle Collisions – Crashes \(h9gi-nx95\), NYC Open Data/);
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	assert.match(page, /q\.set\('inj', '1'\)/, 'kept in the share link');
	assert.match(page, /q\.get\('inj'\) === '1'/);
});

// ---- disks replace the crash dots (Noel, 2026-12-06)
test('dots: disks on hide the crash circles; disks off bring them back', () => {
	assert.equal(IJ.crashDotsVisibility(true), 'none');
	assert.equal(IJ.crashDotsVisibility(false), 'visible');
});

test('dots: wiring: the disks toggle sets the crash layer from crashDotsVisibility; the stats bar is not touched', () => {
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	assert.match(page, /onToggle: \(\) => \{\s*map\.setLayoutProperty\('crashes', 'visibility', IJ\.crashDotsVisibility\(ij\.s\.on\)\)/);
	// the disks follow the crash-type buttons: the view is built from the map's own filterType
	assert.match(page, /IJ\.viewSQL\(p\.filterType, ijCount\)/);
	assert.doesNotMatch(page, /StatsBar[^\n]*ij\./, 'the stats bar does not read the disks');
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
	// the section opens on a phone (folded) while the disks are on
	assert.match(filters, /<details class="acc" open=\{!folded \|\| ij\.on\}>\s*<summary>Filter by Crash Type/);
});

test('tap: the page opens the nearest pile of any layer, not the first layer it asks', () => {
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	assert.match(page, /OVERLAYS\.map\(\(o\) => \(\{ o, d: o\.distance\(e\) \}\)\)/);
	assert.doesNotMatch(page, /sm\.click\(e\) \|\| ij\.click\(e\)/);
});

// ---- Crash disks (Noel, 2026-12-06): one disk per crash, the dots' colors, dashed black rim
test('crash disks: the default count; one disk per crash, classed as the dots are', () => {
	assert.equal(IJ.readCount(null), 'crashes');
	assert.equal(IJ.readCount('people'), 'people');
	assert.equal(IJ.readCount('nonsense'), 'crashes');
	const v = IJ.viewSQL(ALL);
	assert.match(v, /CAST\(1 AS INTEGER\) AS n/, 'n is 1 per crash');
	assert.match(v, /THEN 1 ELSE 0 END AS INTEGER\) AS c_fat/);
	assert.match(IJ.viewSQL(ALL, 'people'), /number_of_pedestrian_killed, 0\) \+/, 'people: n adds the people');
	const p = { startDate: '2026-01', endDate: '2026-09', geo: 'citywide', identifier: '', filterType: { ...ALL, noInjuryFatality: false },
		filterVehicle: { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true } };
	assert.notEqual(IJ.injuriesWhere(p, 'crashes'), IJ.injuriesWhere(p, 'people'), 'the count is part of the cache key');
	assert.match(IJ.pointsSQL('TRUE', [[-74, 40.7], [-73.9, 40.8]]), /sum\(c_fat\) AS DOUBLE\) AS c_fat.*sum\(ped_i\)/s);
});

test('crash disks: colors are the crash dots\' own (app.css and +page.svelte), deaths on top', () => {
	const css = readFileSync('src/app.css', 'utf8');
	const v = (name) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))[1];
	assert.equal(IJ.groupColor('c_fat'), v('orange-red'));
	assert.equal(IJ.groupColor('c_inj'), v('orange'));
	assert.equal(IJ.groupColor('c_none'), v('yellow-orange'));
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	assert.match(page, new RegExp(`FATALITY = '${IJ.CRASH_COLORS.fatality}'`));
	assert.match(page, new RegExp(`INJURY = '${IJ.CRASH_COLORS.injury}'`));
	assert.match(page, new RegExp(`NONE = '${IJ.CRASH_COLORS.none}'`));
	assert.deepEqual(IJ.CRASH_ORDER, ['c_none', 'c_inj', 'c_fat'], 'bottom up: none, injury, fatality on top');
	const g = IJ.rowGroups({ c_none: 5, c_inj: 3, c_fat: 1 }, 'crashes');
	assert.deepEqual(PL.mixChips(g, IJ.orderFor('crashes')), ['c_none', 'c_none', 'c_none', 'c_none', 'c_none', 'c_inj', 'c_inj', 'c_inj', 'c_fat']);
	// past the cap a fatal crash keeps its disk, on top
	const big = PL.mixChips({ c_none: 30, c_inj: 60, c_fat: 1 }, IJ.CRASH_ORDER);
	assert.equal(big.length, P.STACK_CAP);
	assert.equal(big.at(-1), 'c_fat');
	// every crash disk is the same size and dashed; people disks solid
	const st = IJ.CRASH_ORDER.map(IJ.chipStyle);
	assert.ok(st.every((x) => x.r === st[0].r && x.edgePx === st[0].edgePx && x.dashes === PL.DASHES && x.edge === '#000000'));
	assert.equal(IJ.chipStyle('ped_i').dashes, 0);
	assert.equal(IJ.dashFor('crashes'), PL.DASHES);
	assert.equal(IJ.dashFor('people'), 0);
});

test('crash disks: card counts crashes by kind, names the source, never "midblock"', () => {
	const r = { lat: 40.7429, lon: -73.9927, n: 9, crashes: 9, first: 202601, last: 202609, c_none: 5, c_inj: 3, c_fat: 1 };
	const c = IJ.card(r, 'crashes');
	assert.equal(c.line, '9 crashes at this point, January 2026 to September 2026');
	assert.deepEqual(c.rows, ['1 crash with a death', '3 crashes with injuries, no death', '5 crashes with no one hurt']);
	assert.match(c.source, /h9gi-nx95/);
	assert.match(c.source, /Modified by BetaNYC/);
	assert.match(IJ.popupHTML(r, 'crashes'), /By crash type/);
	for (const t of [c.line, ...c.rows, ...c.notes, c.source, IJ.statusLine({ mode: 'stacks', total: 9, shown: 1, capNote: 12, count: 'crashes' })])
		assert.doesNotMatch(t, /midblock|mid-block/i);
	assert.match(IJ.statusLine({ mode: 'stacks', total: 9, shown: 1, capNote: 12, count: 'crashes' }), /dashed black rim/);
});

test('crash disks: wiring: disk images, count choice in the URL, dashes in 3D', () => {
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	assert.match(page, /shape: 'disk'/);
	assert.match(page, /q\.set\('injc', 'people'\)/);
	assert.match(page, /IJ\.readCount\(q\.get\('injc'\)\)/);
	const overlay = readFileSync('src/lib/overlay.svelte.js', 'utf8');
	assert.match(overlay, /PL\.diskImage\(/);
	const filters = readFileSync('src/lib/Filters.svelte', 'utf8');
	assert.match(filters, /role="radiogroup"/);
	assert.match(filters, />people hurt</);
});
