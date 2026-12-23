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
// Colors (#118): everyone injured is the crash dots' injury orange, everyone killed their fatality
// red, on top of the pile. Only the mark says the person type (none, dot, stripe, cross). Four shades
// of orange were live for a day: the darkest read as black, the palest as white (Noel, 2026-12-23).
// Round disks, so they never read as the summons' square tickets. Tested in tests/injuries.test.mjs.
//
// Until #118 a second count, one disk per crash ("crashes"), was the default. A tester found a count
// of crashes no use, so one disk is always one person. Old links' injc= key is ignored.
import { crashWhere } from './sql.js';
import { monthSpan, CHIP_RADIUS } from './parking.js';

export const TABLE = 'injuries';
const CRASHES = 'crashes_all_prod_v2';

/** Everyone injured, and the big circles zoomed out: the crash dots' injury orange (+page.svelte INJURY). */
export const INJ_COLOR = '#fd8d3c';
/** Their outline, and the halo and color of the numbers on circles and piles: a dark orange. */
export const CIRCLE_EDGE = '#662500';
/** Outline of a disk, and the rim of its 3D disc. */
export const EDGE = '#1b1b1b';
/** Everyone killed: the crash dots' fatality red (+page.svelte FATALITY, app.css --orange-red, #110). */
export const KILLED_COLOR = '#e31a1c';

/** The person types, as NYPD counts them, with the mark drawn on the disk (piles.js diskImage). "Unknown" is persons_injured (or killed) minus the three named types, as
 * the crash popup's Unknown row. */
export const TYPES = [
	{ key: 'ped', person: 'pedestrian', label: 'Pedestrian', mark: '' },
	{ key: 'cyc', person: 'cyclist', label: 'Cyclist', mark: 'dot' },
	{ key: 'mot', person: 'motorist', label: 'Motorist', mark: 'stripe' },
	{ key: 'unk', person: 'unknown', label: 'Unknown', mark: 'cross' }
];

/** Groups bottom up: every injured type, then every killed type, so deaths sit on top. */
export const GROUPS = [
	...TYPES.map((t) => ({ key: `${t.key}_i`, killed: false, label: `${t.label} injured`, color: INJ_COLOR, mark: t.mark, ink: EDGE })),
	...TYPES.map((t) => ({ key: `${t.key}_k`, killed: true, label: `${t.label} killed`, color: KILLED_COLOR, mark: t.mark, ink: '#ffffff' }))
];
export const GROUP_ORDER = GROUPS.map((g) => g.key);
export const groupColor = (key) => GROUPS.find((g) => g.key === key)?.color ?? INJ_COLOR;
/** Injury disks are this many px more in radius than the other layers' piles, flat and in 3D, so 4 px
 * wider across (Noel, 2026-12-23). To resize the disks, change this. */
export const EXTRA_R = 2;

/** How a flat chip of a group is drawn (piles.js diskImage). */
export function chipStyle(key) {
	const g = GROUPS.find((x) => x.key === key);
	return { fill: groupColor(key), edge: EDGE, r: CHIP_RADIUS + EXTRA_R, edgePx: 0.75, mark: g?.mark ?? '', ink: g?.ink ?? EDGE };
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

/** The view the overlay engine reads: the loaded crashes, one row each, with lat5/lon5, the people
 * in each group, and `n`, all the people switched on. */
export function viewSQL(ft) {
	const on = groupsOn(ft);
	const cols = GROUP_ORDER.map((g) => `CAST(${on.includes(g) ? `COALESCE(${COL[g]}, 0)` : '0'} AS INTEGER) AS ${g}`);
	const n = on.length ? on.map((g) => `COALESCE(${COL[g]}, 0)`).join(' + ') : '0';
	return `CREATE OR REPLACE VIEW ${TABLE} AS SELECT *,
    CAST(round(latitude * 1e5) AS INTEGER) AS lat5, CAST(round(longitude * 1e5) AS INTEGER) AS lon5,
    ${cols.join(', ')}, CAST(${n} AS INTEGER) AS n
  FROM ${CRASHES} WHERE has_geom`;
}

/** The crash map's own filters, and only crashes with someone counted. The comment keeps the groups
 * in the cache key. */
export function injuriesWhere(p) {
	return `${crashWhere(p)} AND n > 0 /* ${groupsOn(p.filterType).join(',')} */`;
}

/** One row per crash point in a box: total people, crashes, months, and a count per group. */
export function pointsSQL(where, box) {
	const [[w, s], [e, n]] = box;
	const bb = `AND lon5 BETWEEN ${Math.floor(w * 1e5)} AND ${Math.ceil(e * 1e5)} AND lat5 BETWEEN ${Math.floor(s * 1e5)} AND ${Math.ceil(n * 1e5)}`;
	return `SELECT lat5 / 1e5 AS lat, lon5 / 1e5 AS lon, CAST(sum(n) AS DOUBLE) AS n, CAST(count(*) AS DOUBLE) AS crashes,
      MIN(year * 100 + month) AS first, MAX(year * 100 + month) AS last,
      ${GROUP_ORDER.map((g) => `CAST(sum(${g}) AS DOUBLE) AS ${g}`).join(', ')}
    FROM ${TABLE} WHERE ${where} ${bb} GROUP BY lat5, lon5`;
}

/** A row's people by group. */
export const rowGroups = (r) => Object.fromEntries(GROUP_ORDER.map((g) => [g, Math.max(0, +r[g] || 0)]));

const plural = (k, one, many) => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`;

/** The card for one point: people by type, then the notes and source. */
export function card(r) {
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
export function popupHTML(r) {
	const c = card(r);
	return `<div class="pop pk ij"><h4>${esc(c.title)}</h4><p>${esc(c.line)}</p>
		<h4>By person type</h4><ul>${c.rows.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
		<p class="pk-note">${esc(POINT_NOTE)} ${esc(c.source)}</p></div>`;
}

/** The plain-language line under the switch. */
export function statusLine({ mode, total, shown, capNote }) {
	const n = total.toLocaleString('en-US');
	if (!total) return 'No one injured or killed for these dates, area and person types.';
	if (mode === 'grid') return `${n} people injured or killed. Circles add them up; zoom in to see each pile.`;
	if (mode === 'dense') return `${n} people injured or killed. Too many to pile up here (${shown.toLocaleString('en-US')} points in view); zoom in more, or pick fewer months.`;
	return `${n} people injured or killed. Each disk is one person: orange if injured, red if killed, with deaths on top. A pile stops at ${capNote}, its colors in proportion, with the total above. Tilted, each column is as tall as its count, on one height scale shared with the other layers.`;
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
