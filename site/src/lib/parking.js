// "Illegal parking (311)": complaints to 311 drawn on the crash map, to compare by eye (#36).
// Noel's decisions (2026-11-20): every Illegal Parking type, on by default; no correlation numbers;
// one switch, and the complaints follow the map's own dates and area; the page decides how to draw.
//
// Data: site/static/data/parking/YYYY-MM.parquet (pipeline/build_parking.py), one row per point,
// month and complaint type, with `n` complaints. Points are whole numbers: degrees x 100,000
// (lat5, lon5). Each row carries the crash map's own boundary ids, so S.areaWhere works on it.
//
// How it is drawn, and why (measured 2026-11-20 in Chrome on janus, 1400x900 and 390x844):
// - Zoomed out: GRID. Complaints are added up in square cells CELL_PX screen pixels wide, one
//   circle per cell at the cells' weighted center, area by count. Citywide, October 2026 is 59,307
//   complaints at 28,753 points; a mark per point is a solid smear below zoom 15 and hides the
//   crash dots. Cells keep it to a few hundred circles (606 citywide at zoom 11 for a month, 678
//   for all 83 months), drawn in about 0.35 s, panning at 60 fps.
// - Zoomed in: STACKS. SLAM's stacked chips (SLAM v2 site/src/lib/c311Display.js): one chip per
//   complaint, piled straight up at its point, STACK_STEP_PX screen pixels apart, stopping at
//   STACK_CAP with the total written above. From CHIP_ZOOM on (from AREA_CHIP_ZOOM when an area is
//   picked, since the area already limits what is shown), and only while the chips in and around
//   the view stay at or under CHIP_LIMIT (one month around Atlantic Avenue at zoom 15: 3,532 chips).
// - Zoomed in, but too many chips (long date ranges): DENSE, drawn as the grid with a note to zoom
//   in or pick fewer months. All 83 months at zoom 15 in downtown Brooklyn put 26,391 points in
//   and around the view; one circle per point (SLAM's "sized" mode) turned every block face into
//   one solid blue bar, so the grid is clearer there too.
// Data flow: nothing loads until the switch is on; then only the months the date filter covers,
// 20 to 380 KB each (one month 376 KB; a year 4.1 MB; all 83 months 21.3 MB, about 2.8 s to load
// and add up on a fast connection).
// SQL here writes sum( in lower case on purpose: db.js query() rewrites every "SUM(...) AS name"
// into a DOUBLE cast for the crash queries, and that rewrite breaks nested casts such as
// COALESCE(SUM(n), 0) AS DOUBLE. These queries cast to DOUBLE themselves.
import { dateWhere, areaWhere } from './sql.js';

/** Chips: SLAM's sizes, in screen pixels, so a stack keeps its height at every zoom. */
export const STACK_CAP = 12;
export const STACK_STEP_PX = 3;
export const CHIP_RADIUS = 3.5;

/** Zoom from which chips are drawn: at 15 one pixel is about 3.6 m in NYC, so two addresses 25 m
 * apart sit 7 px apart, about one chip; at 14 they overlap into one blur. */
export const CHIP_ZOOM = 15;
/** With an area picked (a community board, a drawn area...), chips from this zoom on. */
export const AREA_CHIP_ZOOM = 14;
/** Most chips drawn at once. Each chip is a feature in a GeoJSON source split over STACK_CAP
 * layers; 15,000 kept panning at 60 fps on desktop and phone (PR numbers). */
export const CHIP_LIMIT = 15000;
/** Grid cell width in screen pixels (at the integer zoom). */
export const CELL_PX = 40;
/** Circle radius range in pixels: area grows with the count. */
export const R_MIN = 4;
export const R_MAX = 22;

/**
 * One color for every complaint type. Cool blue (BetaNYC Blue, as SLAM's active licenses), so it
 * never reads as one of the crash colors (red, orange, yellow). Contrast against the basemap's
 * land, parks and water is checked in tests/parking.test.mjs (WCAG 2.2 SC 1.4.11 asks 3:1 of
 * graphical objects). The white edge keeps stacked chips apart, as in SLAM.
 */
export const PARKING_COLOR = '#2359a8';
export const PARKING_EDGE = '#ffffff';
/** Grid circles: see-through fill so crashes under them show, dark edge carries 3:1. */
export const CIRCLE_EDGE = '#163a70';
export const CIRCLE_OPACITY = 0.45;

/** NYC's latitude, for square cells: a degree of longitude is cos(40.7°) of a degree of latitude. */
const COS_NYC = Math.cos((40.7 * Math.PI) / 180);

/** Months "YYYY-MM" from start to end, inclusive, that the data has. */
export function monthsToLoad(start, end, available) {
	return available.filter((m) => m >= start && m <= end);
}

/**
 * Grid cell size at a zoom, in the data's units (degrees x 100,000): [lon step, lat step].
 * MapLibre's world is 512 px wide at zoom 0 (512 * 2^z at zoom z).
 */
export function cellSize(zoom, cellPx = CELL_PX) {
	const z = Math.floor(zoom);
	const lon = (cellPx * 360) / (512 * 2 ** z);
	return [Math.max(1, Math.round(lon * 1e5)), Math.max(1, Math.round(lon * COS_NYC * 1e5))];
}

/** One number per point (lat5 has 7 digits), for the drawn-area table parking_custom. */
export const POINT_KEY = '(CAST(lon5 AS BIGINT) * 100000000 + lat5)';

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * The WHERE clause: the map's dates and area (the same SQL the crashes use), and the types
 * still switched on. `off` is the set of types switched off; everything is on by default.
 * @param {{startDate: string, endDate: string, geo: string, identifier: string, lngLats?: number[][]}} p
 * @param {string[]} off
 */
export function parkingWhere(p, off = []) {
	const area = p.geo === 'custom'
		? (p.lngLats?.length ? `AND ${POINT_KEY} IN (SELECT k FROM parking_custom)` : '')
		: areaWhere(p.geo, p.identifier);
	const types = off.length ? `AND descriptor NOT IN (${off.map(q).join(', ')})` : '';
	return `${dateWhere(p.startDate, p.endDate)} ${area} ${types}`;
}

/** [[w, s], [e, n]] in degrees to the data's units, as a WHERE fragment. */
export function bboxWhere(b) {
	const [[w, s], [e, n]] = b;
	return `AND lon5 BETWEEN ${Math.floor(w * 1e5)} AND ${Math.ceil(e * 1e5)} AND lat5 BETWEEN ${Math.floor(s * 1e5)} AND ${Math.ceil(n * 1e5)}`;
}

/** Grow a [[w, s], [e, n]] box by `f` of its size on every side. */
export function padBox(b, f = 0.5) {
	const [[w, s], [e, n]] = b;
	const dx = (e - w) * f, dy = (n - s) * f;
	return [[w - dx, s - dy], [e + dx, n + dy]];
}

/** Is box `a` inside box `b`? */
export const boxInside = (a, b) => a[0][0] >= b[0][0] && a[0][1] >= b[0][1] && a[1][0] <= b[1][0] && a[1][1] <= b[1][1];

/** Grid cells in a box: count, and the count-weighted center of the complaints in each cell. */
export function gridSQL(where, [dx, dy], box) {
	return `SELECT CAST(sum(n) AS DOUBLE) AS n,
      sum(n * CAST(lon5 AS DOUBLE)) / sum(n) / 1e5 AS lon, sum(n * CAST(lat5 AS DOUBLE)) / sum(n) / 1e5 AS lat
    FROM parking WHERE ${where} ${bboxWhere(box)}
    GROUP BY floor(lon5 / ${dx}), floor(lat5 / ${dy})`;
}

/** The biggest cell anywhere in the filtered data at this cell size, for a size scale that does
 * not change while panning. */
export function gridMaxSQL(where, [dx, dy]) {
	return `SELECT CAST(max(s) AS DOUBLE) AS max FROM (SELECT sum(n) AS s FROM parking WHERE ${where}
    GROUP BY floor(lon5 / ${dx}), floor(lat5 / ${dy}))`;
}

/** How many points, and how many chips they would make, in a box. */
export function chipCountSQL(where, box, cap = STACK_CAP) {
	return `SELECT COUNT(*) AS points, CAST(COALESCE(sum(LEAST(t, ${cap})), 0) AS DOUBLE) AS chips,
      CAST(COALESCE(MAX(t), 0) AS DOUBLE) AS max
    FROM (SELECT sum(n) AS t FROM parking WHERE ${where} ${bboxWhere(box)} GROUP BY lat5, lon5)`;
}

/** One row per point in a box: count, address, and the count per type ("Blocked Hydrant: 3; ..."). */
export function pointsSQL(where, box) {
	return `WITH t AS (
      SELECT lat5, lon5, descriptor, sum(n) AS k, ANY_VALUE(addr) AS addr,
        MIN(year * 100 + month) AS first, MAX(year * 100 + month) AS last
      FROM parking WHERE ${where} ${bboxWhere(box)} GROUP BY lat5, lon5, descriptor)
    SELECT lat5 / 1e5 AS lat, lon5 / 1e5 AS lon, CAST(sum(k) AS DOUBLE) AS n,
      COALESCE(MAX(addr), '') AS addr, MIN(first) AS first, MAX(last) AS last,
      STRING_AGG(descriptor || ': ' || k, '; ' ORDER BY k DESC, descriptor) AS types
    FROM t GROUP BY lat5, lon5`;
}

/** Complaints and points in the whole filtered data (what the switch's line reports). */
export function totalSQL(where) {
	return `SELECT CAST(COALESCE(sum(n), 0) AS DOUBLE) AS n FROM parking WHERE ${where}`;
}

/**
 * Which way to draw. `chips` is how many chips the points in view would make (null when not
 * counted, i.e. zoomed out).
 * @param {{zoom: number, areaPicked: boolean, chips: number | null}} s
 * 'dense' is drawn like 'grid'; only the words under the switch differ.
 * @returns {'grid' | 'stacks' | 'dense'}
 */
export function chooseMode({ zoom, areaPicked, chips }) {
	if (zoom < (areaPicked ? AREA_CHIP_ZOOM : CHIP_ZOOM)) return 'grid';
	return chips != null && chips <= CHIP_LIMIT ? 'stacks' : 'dense';
}

/** Does this zoom need the chip count first? */
export const needsChipCount = (zoom, areaPicked) => zoom >= (areaPicked ? AREA_CHIP_ZOOM : CHIP_ZOOM);

/**
 * Circle radius: its area grows with the count (radius with the square root), from R_MIN for one
 * complaint to R_MAX for the biggest (`max`).
 */
export function radius(n, max) {
	if (!(max > 1)) return R_MIN;
	return Math.round((R_MIN + (R_MAX - R_MIN) * Math.sqrt((Math.max(n, 1) - 1) / (max - 1))) * 10) / 10;
}

const point = (lon, lat, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

/** Grid rows to circles. */
export function gridFeatures(rows, max) {
	const features = rows.map((r) => point(r.lon, r.lat, { n: r.n, r: radius(r.n, max) }));
	features.sort((a, b) => b.properties.n - a.properties.n); // big first, so small ones draw on top
	return { type: 'FeatureCollection', features };
}

/** Point rows to one summary feature each (the total above a full stack). */
export function pointFeatures(rows) {
	const features = rows.map((r) => point(r.lon, r.lat, { n: r.n }));
	features.sort((a, b) => b.properties.n - a.properties.n);
	return { type: 'FeatureCollection', features };
}

/**
 * Chips for the stacked view (SLAM's stackChips, from counted rows): one feature per complaint
 * with its level `i` (0 = bottom), only for levels below the cap. `n` is the point's total, `k`
 * the row's place in `rows`: a tap finds its spot by `k`, since the coordinates MapLibre hands
 * back from its tiles are rounded and no longer match the row's exactly.
 */
export function stackChips(rows, cap = STACK_CAP) {
	const features = [];
	rows.forEach((r, k) => {
		for (let i = 0; i < Math.min(r.n, cap); i++) features.push(point(r.lon, r.lat, { i, n: r.n, k }));
	});
	return { type: 'FeatureCollection', features };
}

/** "2026-10" from 202610. */
export const ym = (v) => `${Math.floor(v / 100)}-${String(v % 100).padStart(2, '0')}`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "October 2026", or "March 2025 to October 2026". */
export function monthSpan(first, last) {
	const f = (v) => `${MONTHS[(v % 100) - 1]} ${Math.floor(v / 100)}`;
	return first === last ? f(first) : `${f(first)} to ${f(last)}`;
}

/** The plain-language line under the switch. */
export function statusLine({ mode, total, shown, firstMonth, startDate, endDate }) {
	if (endDate < firstMonth) return `311 data starts in ${monthSpan(+firstMonth.replace('-', ''), +firstMonth.replace('-', ''))}. Pick later dates to see illegal parking reports.`;
	const n = total.toLocaleString('en-US');
	const early = startDate < firstMonth ? ` (311 data starts in ${monthSpan(+firstMonth.replace('-', ''), +firstMonth.replace('-', ''))})` : '';
	if (!total) return `No illegal parking reports for these dates and area${early}.`;
	if (mode === 'grid') return `${n} reports${early}. Circles add up the reports nearby; zoom in to see each one.`;
	if (mode === 'dense') return `${n} reports${early}. Too many to pile up here (${shown.toLocaleString('en-US')} spots in view), so circles add them up. Zoom in more, or pick fewer months.`;
	return `${n} reports${early}. Each chip is one report; a stack stops at ${STACK_CAP}, with the total above.`;
}
