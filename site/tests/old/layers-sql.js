// The map layers' old SQL (parking, summonses, injury disks), kept as the answer key like sql.js.
import { dateWhere, areaWhere, crashWhere } from './sql.js';
import { GROUP_ORDER, groupsOn } from '../../src/lib/injuries.js';
import { NYC_RULES } from '../../src/lib/summons.js';
import { STACK_CAP } from '../../src/lib/parking.js';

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
export function parkingPointsSQL(where, box) {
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

const LAW_SQL = `CASE WHEN chg_law_cd IN (${NYC_RULES.map((l) => `'${l}'`).join(', ')}) THEN 'NYC' ELSE coalesce(chg_law_cd, '') END`;


/** The map's dates and area, and the categories still on (`off` is switched off). */
export function summonsWhere(p, off = []) {
	const area = p.geo === 'custom'
		? (p.lngLats?.length ? `AND ${POINT_KEY} IN (SELECT k FROM summons_custom)` : '')
		: areaWhere(p.geo, p.identifier);
	const cats = off.length ? `AND veh_category NOT IN (${off.map(q).join(', ')})` : '';
	return `${dateWhere(p.startDate, p.endDate)} ${area} ${cats}`;
}

/**
 * One row per point in a box: the total, months, and two lists for the card, "CATEGORY: n" and
 * "LAW|CODE: n" (top codes first, NYC and NYCTRR as one law).
 */
export function summonsPointsSQL(where, box) {
	const [[w, s], [e, n]] = box;
	const bb = `AND lon5 BETWEEN ${Math.floor(w * 1e5)} AND ${Math.ceil(e * 1e5)} AND lat5 BETWEEN ${Math.floor(s * 1e5)} AND ${Math.ceil(n * 1e5)}`;
	return `WITH b AS (SELECT * FROM summons WHERE ${where} ${bb}),
    c AS (SELECT lat5, lon5, veh_category, sum(n) AS k FROM b GROUP BY ALL),
    d AS (SELECT lat5, lon5, ${LAW_SQL} || '|' || coalesce(violation_code, '') AS code, sum(n) AS k FROM b GROUP BY ALL),
    t AS (SELECT lat5, lon5, sum(n) AS n, MIN(year * 100 + month) AS first, MAX(year * 100 + month) AS last FROM b GROUP BY ALL)
    SELECT t.lat5 / 1e5 AS lat, t.lon5 / 1e5 AS lon, CAST(t.n AS DOUBLE) AS n, t.first, t.last,
      (SELECT STRING_AGG(veh_category || ': ' || k, '; ' ORDER BY k DESC, veh_category) FROM c
        WHERE c.lat5 = t.lat5 AND c.lon5 = t.lon5) AS cats,
      (SELECT STRING_AGG(code || ': ' || k, '; ' ORDER BY k DESC, code) FROM d
        WHERE d.lat5 = t.lat5 AND d.lon5 = t.lon5) AS codes
    FROM t`;
}

export { GROUP_ORDER as GROUPS };
const TABLE = 'injuries', CRASHES = 'crashes_all_prod_v2';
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
export function injuryPointsSQL(where, box) {
	const [[w, s], [e, n]] = box;
	const bb = `AND lon5 BETWEEN ${Math.floor(w * 1e5)} AND ${Math.ceil(e * 1e5)} AND lat5 BETWEEN ${Math.floor(s * 1e5)} AND ${Math.ceil(n * 1e5)}`;
	return `SELECT lat5 / 1e5 AS lat, lon5 / 1e5 AS lon, CAST(sum(n) AS DOUBLE) AS n, CAST(count(*) AS DOUBLE) AS crashes,
      MIN(year * 100 + month) AS first, MAX(year * 100 + month) AS last,
      ${GROUP_ORDER.map((g) => `CAST(sum(${g}) AS DOUBLE) AS ${g}`).join(', ')}
    FROM ${TABLE} WHERE ${where} ${bb} GROUP BY lat5, lon5`;
}

