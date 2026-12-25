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
// - Zoomed in and TILTED (pitch above TILT_ON): the same stacks as real 3D discs (Noel, 2026-11-20).
//   Each chip is a short disc extruded off the street with a fill-extrusion layer, one on top of
//   the other with a small gap, so a busy spot grows a column that leans and turns with the map.
//   Flat again below TILT_OFF: seen from straight above, 3D discs collapse into one dot, so the flat
//   screen-pixel stacks stay for an untilted map. Sizes and colors: DISC_* below.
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

/** Zoom from which chips are drawn: at 15 one pixel is about 1.8 m in NYC (metersPerPixel), so two
 * addresses 25 m apart sit 14 px apart, two chips; at 14 (3.6 m) they touch and piles merge. */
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
/** 3D discs: the light brightens a disc's top by about 17% (shade() above), so the discs start
 * darker and their tops come out about PARKING_COLOR (#2a5daa), at least 3.8:1 on every basemap
 * fill. A fill-extrusion has no outline: the gap between discs, where the street shows through,
 * does what SLAM's white chip edge does, and the darker sides set each column off the ground. */
export const DISC_COLOR = '#1a4380';
/** Grid circles: see-through fill so crashes under them show, dark edge carries 3:1. */
export const CIRCLE_EDGE = '#163a70';
export const CIRCLE_OPACITY = 0.45;

/** NYC's latitude, for square cells: a degree of longitude is cos(40.7°) of a degree of latitude. */
const COS_NYC = Math.cos((40.7 * Math.PI) / 180);

// ---- 3D chips when the map is tilted (#36, Noel 2026-11-20)
// Read from the MapLibre style spec (fill-extrusion-base, -height, -color: data-driven, in meters;
// a fill-extrusion layer draws Polygons, so each disc is a small polygon) and GL JS 6.19 (the map
// fires pitchstart / pitch / pitchend while it tilts; getPitch() is in degrees, 0 = straight down).

/** Tilt (degrees) above which chips stand up as 3D discs, and below which they lie flat again. Two
 * numbers so a map held near the line does not flicker between the two. MapLibre tilts to 60. */
export const TILT_ON = 10;
export const TILT_OFF = 5;
/** The 3D button's tilt (#121), as BikeStat's. */
export const TILT_3D = 60;

/** '3d' or 'flat' for a pitch, given what is shown now. */
export function chipView(pitch, now = 'flat') {
	if (pitch >= TILT_ON) return '3d';
	if (pitch <= TILT_OFF) return 'flat';
	return now;
}

/** Meters per screen pixel at a zoom, in NYC: MapLibre's world is 512 px wide at zoom 0. */
export function metersPerPixel(zoom) {
	return (40075016.686 * COS_NYC) / (512 * 2 ** zoom);
}

/**
 * Disc sizes, given in screen pixels at the zoom they are built for and turned into meters, so a
 * column looks about as big as a flat stack at every zoom from 14 to 19. A disc is 10 px across
 * and 2 px thick with a 1.5 px gap, so 12 discs make a column 42 px tall, a little taller than
 * SLAM's flat stack (36 px) because a tilted map shortens anything standing up (by about a fifth
 * at 55°). Seen in Chrome 2026-11-20: 8 px discs with 1 px gaps read as one solid post at zoom
 * 16. At zoom 16 (0.9 m a pixel) a disc is 9 m across, about a parked car, and 1.8 m thick, and
 * a full column is 38 m tall; at 15, twice that; at 18, a quarter. A fixed 8 m disc would be 2 px wide at 14 and 70 px at 19,
 * so the sizes follow the zoom instead. The discs are rebuilt when
 * the zoom moves by DISC_REBUILD_ZOOM, so they never drift far from that size.
 */
export const DISC_RADIUS_PX = 5;
export const DISC_HEIGHT_PX = 2;
export const DISC_GAP_PX = 1.5;
export const DISC_SIDES = 16;
export const DISC_REBUILD_ZOOM = 0.5;

/** {r, h, gap, step} in meters for discs built at `zoom`. */
export function discSize(zoom) {
	const m = metersPerPixel(zoom);
	return { r: DISC_RADIUS_PX * m, h: DISC_HEIGHT_PX * m, gap: DISC_GAP_PX * m, step: (DISC_HEIGHT_PX + DISC_GAP_PX) * m };
}

/** A closed ring of `sides` points, radius `r` meters around [lon, lat]. */
export function discRing(lon, lat, r, sides = DISC_SIDES) {
	const dLat = r / 111320; // meters in a degree of latitude
	const dLon = dLat / Math.cos((lat * Math.PI) / 180);
	const ring = [];
	const turn = sides === 4 ? Math.PI / 4 : 0; // a square sits square to the map, not as a diamond
	for (let j = 0; j < sides; j++) {
		const a = (2 * Math.PI * j) / sides + turn;
		ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
	}
	ring.push(ring[0]);
	return ring;
}

/**
 * The 3D stacks: one disc per report at its spot, up to the cap, from the ground up. Each disc
 * carries its base `b` and top `h` in meters (fill-extrusion-base / -height), its level `i`, the
 * spot's total `n` and the spot's place `k` in `rows` (a tap finds the spot by `k`, as for flat chips).
 */
export function stackDiscs(rows, zoom, cap = STACK_CAP, { dxPx = 0, sides = DISC_SIDES } = {}) {
	const { r, h, step } = discSize(zoom);
	const dLon = (dxPx * metersPerPixel(zoom)) / (111320 * COS_NYC); // side-by-side piles (overlay.svelte.js)
	const features = [];
	rows.forEach((row, k) => {
		const ring = discRing(row.lon + dLon, row.lat, r, sides);
		for (let i = 0; i < Math.min(row.n, cap); i++) {
			const b = i * step;
			features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] },
				properties: { i, n: row.n, k, b: round2(b), h: round2(b + h) } });
		}
	});
	return { type: 'FeatureCollection', features };
}
const round2 = (v) => Math.round(v * 100) / 100;

/** Height in meters of the label above a full column: just over its top disc. */
export const columnTop = (zoom, cap = STACK_CAP) => round2(cap * discSize(zoom).step + 8 * metersPerPixel(zoom));

/**
 * The color a disc face is drawn in, as MapLibre GL JS 6.19's fill-extrusion shader computes it
 * (fill_extrusion.vertex.glsl, read from node_modules 2026-11-20) with the default light: intensity
 * 0.5, white, position [1.15, 210, 30]. `dot` is how squarely the face meets the light: the top
 * of a disc 0.996 (cos 30°, any bearing), a side between 0 and 0.575, darker still toward the
 * ground. Used by the tests to keep every face at 3:1 against the basemap.
 */
export function shade(hex, dot, intensity = 0.5) {
	const c = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255);
	const value = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
	const lo = 1 - intensity, hi = Math.max(1 - value + intensity, 1);
	const d = lo + (hi - lo) * dot;
	return '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, (x + 0.03) * d)) * 255).toString(16).padStart(2, '0')).join('');
}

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
 * @param {{startDate: string, endDate: string, geo: string, identifier: string, lngLats?: number[][][]}} p
 * @param {string[]} off
 */
export function parkingWhere(p, off = [], table = 'parking') {
	const area = p.geo === 'custom'
		? (p.lngLats?.length ? `AND ${POINT_KEY} IN (SELECT k FROM ${table}_custom)` : '')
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
export function gridSQL(where, [dx, dy], box, table = 'parking') {
	return `SELECT CAST(sum(n) AS DOUBLE) AS n,
      sum(n * CAST(lon5 AS DOUBLE)) / sum(n) / 1e5 AS lon, sum(n * CAST(lat5 AS DOUBLE)) / sum(n) / 1e5 AS lat
    FROM ${table} WHERE ${where} ${bboxWhere(box)}
    GROUP BY floor(lon5 / ${dx}), floor(lat5 / ${dy})`;
}

/** The biggest cell anywhere in the filtered data at this cell size, for a size scale that does
 * not change while panning. */
export function gridMaxSQL(where, [dx, dy], table = 'parking') {
	return `SELECT CAST(max(s) AS DOUBLE) AS max FROM (SELECT sum(n) AS s FROM ${table} WHERE ${where}
    GROUP BY floor(lon5 / ${dx}), floor(lat5 / ${dy}))`;
}

/** How many points, and how many chips they would make, in a box. */
export function chipCountSQL(where, box, cap = STACK_CAP, table = 'parking') {
	return `SELECT COUNT(*) AS points, CAST(COALESCE(sum(LEAST(t, ${cap})), 0) AS DOUBLE) AS chips,
      CAST(COALESCE(MAX(t), 0) AS DOUBLE) AS max
    FROM (SELECT sum(n) AS t FROM ${table} WHERE ${where} ${bboxWhere(box)} GROUP BY lat5, lon5)`;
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
export function totalSQL(where, table = 'parking') {
	return `SELECT CAST(COALESCE(sum(n), 0) AS DOUBLE) AS n FROM ${table} WHERE ${where}`;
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
