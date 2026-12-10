// DEMO (Noel, 2026-12-06: "I would love to see the injuries stacked up as disks next to the ticket
// types"). "Injuries & deaths (disks)": one disk per person injured or killed, piled at the crash
// point, colored by person type, drawn by the same overlay engine and pile code as the summons
// (overlay.svelte.js, piles.js), so a pile of people stands beside the pile of tickets.
//
// Data: no new download. The crashes the map has already loaded (table crashes_all_prod_v2, from
// NYPD Motor Vehicle Collisions – Crashes, h9gi-nx95) are read through a view, `injuries`, with
// the overlay engine's columns: lat5/lon5 (the crash's own latitude and longitude, to 5 decimals,
// so crashes with the same coordinates make one pile), year, month, and `n`, the people counted.
// The view is rebuilt whenever the person-type buttons change, so `n` and the per-type columns
// only count the types switched on. The rows kept are the crash map's own: the same dates, area,
// person-type and vehicle filters as the dots (sql.js crashWhere).
//
// Colors: four person types, injured a light fill with a dark outline, killed a dark shade of the
// same color with a deep red rim, and deaths drawn on top of the pile.
// Round disks, so they never read as the summons' square tickets; dark-edged light fills, so they
// never read as the parking layer's blue chips with a white edge. Tested in tests/injuries.test.mjs
// with the same checks as the summons chips (piles.test.mjs).
//
// CRASH DISKS (Noel, 2026-12-06: "just put the crash type as orange disks to more or less convert the
// original instead of having radius of volume, stack them up"), now the default count: one disk per
// CRASH, every disk the same size, in the crash dots' own three colors (fatality, injury, none, as
// the legend and app.css --orange-red, --orange, --yellow-orange), piled at the crash point. Count
// is height (3D) or 12 disks and a total (flat), as the summons. Their rim is DASHED black (piles.js
// diskImage, dashRing), so they never read as the summons' or parking chips, whose rims are solid.
// The people count above stays as the second choice, "people hurt" (URL injc=people).
import { crashWhere } from './sql.js';
import { monthSpan, CHIP_RADIUS } from './parking.js';
import { DASHES } from './piles.js';

export const TABLE = 'injuries';
const CRASHES = 'crashes_all_prod_v2';

/** Grid circles zoomed out (every person added up): a dark plum, apart from the parking blue,
 * the summons marine and the crash dots. */
export const INJ_COLOR = '#5b2a6e';
export const CIRCLE_EDGE = '#3a1747';
/** Outline of an injured disk, and the rim of its 3D disc. */
export const EDGE = '#1b1b1b';
/** Outline of a killed disk, and the rim of its 3D disc: a deep red (the crash dots' fatality red,
 * then #f03b20, darkened to reach 3:1 on every basemap fill; #110 made the dots #e31a1c). */
export const DEATH_RIM = '#c8281a';

/** The person types, as NYPD counts them. "Unknown" is persons_injured (or killed) minus the
 * three named types, as the crash popup's Unknown row. */
export const TYPES = [
	{ key: 'ped', person: 'pedestrian', label: 'Pedestrian', color: '#ddff99', dark: '#5d6b40' },
	{ key: 'cyc', person: 'cyclist', label: 'Cyclist', color: '#55aaff', dark: '#24476b' },
	{ key: 'mot', person: 'motorist', label: 'Motorist', color: '#559955', dark: '#244024' },
	{ key: 'unk', person: 'unknown', label: 'Unknown', color: '#66ddcc', dark: '#1c5d56' }
];
/** What one disk is: a crash (the default) or a person hurt or killed. */
export const COUNTS = ['crashes', 'people'];
export const readCount = (v) => (v === 'people' ? 'people' : 'crashes');

/** The crash dots' colors (+page.svelte FATALITY, INJURY, NONE = app.css --orange-red, --orange,
 * --yellow-orange; nyc-crash-mapper cartocss.js). */
export const CRASH_COLORS = { fatality: '#e31a1c', injury: '#fd8d3c', none: '#fecc5c' };
/** The dashed rim of a crash disk. */
export const CRASH_EDGE = '#000000';
/** Crash groups bottom up: no one hurt, then injuries, then deaths on top, as the crash dots draw
 * (fatalities above injuries above none), so the worst harm is the disk you see first: the top chip
 * is the one whole chip in a flat pile, and the top of a column meets the eye first when tilted. */
export const CRASH_GROUPS = [
	{ key: 'c_none', label: 'No injury or death', color: CRASH_COLORS.none, edge: CRASH_EDGE },
	{ key: 'c_inj', label: 'Injury', color: CRASH_COLORS.injury, edge: CRASH_EDGE },
	{ key: 'c_fat', label: 'Fatality', color: CRASH_COLORS.fatality, edge: CRASH_EDGE }
];
export const CRASH_ORDER = CRASH_GROUPS.map((g) => g.key);

/** Groups bottom up: every injured type, then every killed type, so deaths sit on top. */
export const GROUPS = [
	...TYPES.map((t) => ({ key: `${t.key}_i`, type: t.key, killed: false, label: `${t.label} injured`, color: t.color, edge: EDGE })),
	...TYPES.map((t) => ({ key: `${t.key}_k`, type: t.key, killed: true, label: `${t.label} killed`, color: t.dark, edge: DEATH_RIM }))
];
export const GROUP_ORDER = GROUPS.map((g) => g.key);
const ANY = [...CRASH_GROUPS, ...GROUPS];
/** Every group key, crash and people: the layers' color and image lists cover both counts. */
export const ALL_ORDER = ANY.map((g) => g.key);
export const groupColor = (key) => ANY.find((g) => g.key === key)?.color ?? INJ_COLOR;
export const groupEdge = (key) => ANY.find((g) => g.key === key)?.edge ?? EDGE;
export const isDeath = (key) => !!GROUPS.find((g) => g.key === key)?.killed;
export const isCrash = (key) => key.startsWith('c_');
/** The groups piled for a count, bottom up. */
export const orderFor = (count) => (count === 'people' ? GROUP_ORDER : CRASH_ORDER);
/** Dashes on a disk's rim for a count: crash disks dashed, people disks solid. */
export const dashFor = (count) => (count === 'people' ? 0 : DASHES);
/** How a flat chip of a group is drawn (piles.js diskImage): crash disks get the dashed black rim,
 * 1.25 px so the dashes show; people disks keep their solid rim, a wider red one for a death. */
export function chipStyle(key) {
	if (isCrash(key)) return { fill: groupColor(key), edge: CRASH_EDGE, r: 3.5, edgePx: 1.25, dashes: DASHES };
	return { fill: groupColor(key), edge: groupEdge(key), r: CHIP_RADIUS, edgePx: isDeath(key) ? 1.5 : 0.75, dashes: 0 };
}

/** The words for a point, in the legend and the card (tested for the summons wording rule). */
export const POINT_NOTE = "Crash points are where NYPD placed the crash. Ticket points are NYPD's point for the block or corner, so piles near each other are not the same spot.";
export const SOURCE = { name: 'Motor Vehicle Collisions – Crashes', id: 'h9gi-nx95', url: 'https://data.cityofnewyork.us/d/h9gi-nx95' };
export const SOURCE_LINE = `Source: NYPD Motor Vehicle Collisions – Crashes (${SOURCE.id}), NYC Open Data. Modified by BetaNYC: people counted per crash point.`;

/**
 * Which groups the person-type buttons leave on. The map has no Unknown button; Unknown people
 * count for a harm when all three of its types are on (as sql.js typeWhere and the charts do).
 * @param {{ injury: Record<string, boolean>, fatality: Record<string, boolean> }} ft
 */
export function groupsOn(ft) {
	const on = [];
	for (const [harm, killed] of [['injury', false], ['fatality', true]]) {
		const h = ft[harm] ?? {};
		const all = h.cyclist && h.motorist && h.pedestrian;
		for (const t of TYPES) if (t.key === 'unk' ? all : h[t.person]) on.push(`${t.key}_${killed ? 'k' : 'i'}`);
	}
	return on;
}

/** Each group's count per crash, as SQL. */
const COL = {
	ped_i: 'number_of_pedestrian_injured', cyc_i: 'number_of_cyclist_injured', mot_i: 'number_of_motorist_injured',
	unk_i: 'GREATEST(0, number_of_persons_injured - (number_of_pedestrian_injured + number_of_cyclist_injured + number_of_motorist_injured))',
	ped_k: 'number_of_pedestrian_killed', cyc_k: 'number_of_cyclist_killed', mot_k: 'number_of_motorist_killed',
	unk_k: 'GREATEST(0, number_of_persons_killed - (number_of_pedestrian_killed + number_of_cyclist_killed + number_of_motorist_killed))'
};

/** A crash's kind, as +page.svelte colors its dot: killed() first, then injured(), else none. */
const KILLED = '(COALESCE(number_of_persons_killed, 0) > 0 OR COALESCE(number_of_cyclist_killed, 0) > 0 OR COALESCE(number_of_pedestrian_killed, 0) > 0 OR COALESCE(number_of_motorist_killed, 0) > 0)';
const INJURED = '(COALESCE(number_of_persons_injured, 0) > 0 OR COALESCE(number_of_cyclist_injured, 0) > 0 OR COALESCE(number_of_pedestrian_injured, 0) > 0 OR COALESCE(number_of_motorist_injured, 0) > 0)';
const CRASH_COL = {
	c_fat: `CASE WHEN ${KILLED} THEN 1 ELSE 0 END`,
	c_inj: `CASE WHEN NOT ${KILLED} AND ${INJURED} THEN 1 ELSE 0 END`,
	c_none: `CASE WHEN NOT ${KILLED} AND NOT ${INJURED} THEN 1 ELSE 0 END`
};

/** The view the overlay engine reads: the loaded crashes, one row each, with lat5/lon5 and `n`:
 * 1 per crash (count 'crashes'), or the people switched on (count 'people'). Both counts' group
 * columns are always there. */
export function viewSQL(ft, count = 'crashes') {
	const on = groupsOn(ft);
	const cols = GROUP_ORDER.map((g) => `CAST(${on.includes(g) ? `COALESCE(${COL[g]}, 0)` : '0'} AS INTEGER) AS ${g}`);
	const crashCols = CRASH_ORDER.map((g) => `CAST(${CRASH_COL[g]} AS INTEGER) AS ${g}`);
	const n = count === 'people' ? (on.length ? on.map((g) => `COALESCE(${COL[g]}, 0)`).join(' + ') : '0') : '1';
	return `CREATE OR REPLACE VIEW ${TABLE} AS SELECT *,
    CAST(round(latitude * 1e5) AS INTEGER) AS lat5, CAST(round(longitude * 1e5) AS INTEGER) AS lon5,
    ${cols.join(', ')}, ${crashCols.join(', ')}, CAST(${n} AS INTEGER) AS n
  FROM ${CRASHES} WHERE has_geom`;
}

/** The crash map's own filters (so every crash the dots show, for crash disks), and only crashes
 * with someone counted (people disks). The comment keeps the count and groups in the cache key. */
export function injuriesWhere(p, count = 'crashes') {
	return `${crashWhere(p)} AND n > 0 /* ${count} ${groupsOn(p.filterType).join(',')} */`;
}

/** One row per crash point in a box: total people, crashes, months, and a count per group. */
export function pointsSQL(where, box) {
	const [[w, s], [e, n]] = box;
	const bb = `AND lon5 BETWEEN ${Math.floor(w * 1e5)} AND ${Math.ceil(e * 1e5)} AND lat5 BETWEEN ${Math.floor(s * 1e5)} AND ${Math.ceil(n * 1e5)}`;
	return `SELECT lat5 / 1e5 AS lat, lon5 / 1e5 AS lon, CAST(sum(n) AS DOUBLE) AS n, CAST(count(*) AS DOUBLE) AS crashes,
      MIN(year * 100 + month) AS first, MAX(year * 100 + month) AS last,
      ${ALL_ORDER.map((g) => `CAST(sum(${g}) AS DOUBLE) AS ${g}`).join(', ')}
    FROM ${TABLE} WHERE ${where} ${bb} GROUP BY lat5, lon5`;
}

/** A row's counts by group, for a count (people by default, as before). */
export const rowGroups = (r, count = 'people') => Object.fromEntries(orderFor(count).map((g) => [g, Math.max(0, +r[g] || 0)]));

const plural = (k, one, many) => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`;

export const CRASH_SOURCE_LINE = `Source: NYPD Motor Vehicle Collisions – Crashes (${SOURCE.id}), NYC Open Data. Modified by BetaNYC: crashes counted per crash point.`;

/** The card for one point: counts by person type (people), or by crash kind (crashes), then the
 * notes and source. */
export function card(r, count = 'people') {
	if (count !== 'people') {
		const c = rowGroups(r, 'crashes');
		return {
			title: 'Crashes (NYPD crash reports)',
			line: `${plural(r.n, 'crash', 'crashes')} at this point, ${monthSpan(r.first, r.last)}`,
			killed: c.c_fat,
			rows: [[c.c_fat, 'with a death'], [c.c_inj, 'with injuries, no death'], [c.c_none, 'with no one hurt']]
				.filter(([k]) => k).map(([k, w]) => `${plural(k, 'crash', 'crashes')} ${w}`),
			notes: [POINT_NOTE],
			source: CRASH_SOURCE_LINE
		};
	}
	const g = rowGroups(r);
	const rows = TYPES.map((t) => ({ label: t.label, injured: g[`${t.key}_i`], killed: g[`${t.key}_k`] }))
		.filter((x) => x.injured || x.killed)
		.map((x) => `${x.label}: ${[x.injured ? `${x.injured.toLocaleString('en-US')} injured` : '', x.killed ? `${x.killed.toLocaleString('en-US')} killed` : ''].filter(Boolean).join(', ')}`);
	const killed = TYPES.reduce((a, t) => a + g[`${t.key}_k`], 0);
	return {
		title: 'Injuries and deaths (NYPD crash reports)',
		line: `${plural(r.n, 'person', 'people')} hurt or killed in ${plural(r.crashes, 'crash', 'crashes')} at this point, ${monthSpan(r.first, r.last)}`,
		killed,
		rows,
		notes: [POINT_NOTE],
		source: SOURCE_LINE
	};
}

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The desktop popup, from card(). */
export function popupHTML(r, count = 'people') {
	const c = card(r, count);
	return `<div class="pop pk ij"><h4>${esc(c.title)}</h4><p>${esc(c.line)}</p>
		<h4>${count === 'people' ? 'By person type' : 'By crash type'}</h4><ul>${c.rows.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
		<p class="pk-note">${esc(POINT_NOTE)} ${esc(c.source)}</p></div>`;
}

/** The plain-language line under the switch. */
export function statusLine({ mode, total, shown, capNote, count = 'people' }) {
	const n = total.toLocaleString('en-US');
	if (count !== 'people') {
		if (!total) return 'No crashes for these dates, area and crash types.';
		if (mode === 'grid') return `${n} crashes. Circles add them up; zoom in to see each pile.`;
		if (mode === 'dense') return `${n} crashes. Too many to pile up here (${shown.toLocaleString('en-US')} points in view); zoom in more, or pick fewer months.`;
		return `${n} crashes. Each disk is one crash, all the same size, in the crash dots' colors, with a dashed black rim; deaths on top, then injuries, then no one hurt. A pile stops at ${capNote}, its colors in proportion, with the total above. Tilted, each column is as tall as its count, on one height scale shared with the other layers.`;
	}
	if (!total) return 'No one injured or killed for these dates, area and person types.';
	if (mode === 'grid') return `${n} people injured or killed. Circles add them up; zoom in to see each pile.`;
	if (mode === 'dense') return `${n} people injured or killed. Too many to pile up here (${shown.toLocaleString('en-US')} points in view); zoom in more, or pick fewer months.`;
	return `${n} people injured or killed. Each disk is one person, colored by person type; deaths are dark with a red rim, on top. A pile stops at ${capNote}, its colors in proportion, with the total above. Tilted, each column is as tall as its count, on one height scale shared with the other layers.`;
}

/** Disks on, crash dots off (Noel, 2026-12-06): the disks stand at the crash point, so the orange
 * and red crash circles would sit on them and say the same thing twice. Off again, the dots return.
 * The value for the crash layer's `visibility`. */
export const crashDotsVisibility = (disksOn) => (disksOn ? 'none' : 'visible');

/** Every month from "YYYY-MM" to "YYYY-MM", as the engine's meta.months (nothing to download:
 * the crashes are already loaded by the map). */
export function metaFor(minMonth, maxMonth) {
	const months = [];
	for (let y = +minMonth.slice(0, 4), m = +minMonth.slice(5, 7); `${y}-${String(m).padStart(2, '0')}` <= maxMonth; m === 12 ? (y++, m = 1) : m++)
		months.push({ month: `${y}-${String(m).padStart(2, '0')}`, bytes: 0 });
	return { months, first_month: minMonth, last_month: maxMonth };
}
