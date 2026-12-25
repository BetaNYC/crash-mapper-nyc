// Custom Area: a polygon the user draws. The original sends it to PostGIS as
// ST_Contains(ST_GeomFromText('POLYGON((...))'), the_geom) (map sql_queries.js
// filterByCustomAreaClause, chart sqlCustomGeography).
// CHANGED: no spatial extension in the browser. We pick the crashes inside the polygon once
// (bounding box in DuckDB, then a point-in-polygon test here) and keep their ids in the table
// custom_ids, which every query then filters on.
import { query, loadedVersion, overlayLoadedVersion } from './db.js';
import { POINT_KEY } from './parking.js';
import { inside } from './drawn.js';

/** SQL for the rows inside a ring's bounding box, before the exact test. */
const box = (ring, x, y, k = 1) => {
	const xs = ring.map((p) => p[0] * k), ys = ring.map((p) => p[1] * k);
	return `${x} BETWEEN ${Math.min(...xs)} AND ${Math.max(...xs)} AND ${y} BETWEEN ${Math.min(...ys)} AND ${Math.max(...ys)}`;
};

// One table per name, rewritten for each new set of shapes. Calls wait their turn, and one that a newer
// call has replaced does nothing, so a slow old request can never put its shapes back under a new one's numbers.
const wanted = /** @type {Record<string, string>} */ ({}), turn = /** @type {Record<string, Promise<any>>} */ ({});
function inTurn(table, rings, work) {
	const shapes = (wanted[table] = JSON.stringify(rings));
	return (turn[table] = (turn[table] ?? Promise.resolve()).catch(() => {}).then(() => (wanted[table] === shapes ? work(shapes) : undefined)));
}

let current = '';
/** Fill custom_ids(cartodb_id, area) with the crashes inside each ring (#86: up to two; area is 0 or 1).
 * A crash inside both has two rows. */
export const setCustomArea = (rings) => inTurn('crashes', rings, async (shapes) => {
	const key = shapes + '@' + loadedVersion(); // redo when more years load
	if (key === current) return;
	const parts = [];
	for (const [i, ring] of rings.entries()) {
		const rows = await query(`SELECT cartodb_id, longitude, latitude FROM crashes_all_prod_v2 WHERE has_geom AND ${box(ring, 'longitude', 'latitude')}`);
		const ids = rows.filter((r) => inside([r.longitude, r.latitude], ring)).map((r) => r.cartodb_id);
		parts.push(`SELECT unnest([${ids.length ? ids.join(',') : 'NULL'}]::INTEGER[]) AS cartodb_id, ${i} AS area`);
	}
	await query(`CREATE OR REPLACE TABLE custom_ids AS ${parts.join(' UNION ALL ')}`);
	current = key;
});

/** WHERE clause for crashes inside the drawn area. */
export const customWhere = 'AND cartodb_id IN (SELECT cartodb_id FROM custom_ids)';

const currentOverlay = /** @type {Record<string, string>} */ ({});
/** The same for a map overlay's points (#36 parking, #84 summons): their keys go in <table>_custom. */
export const setOverlayCustomArea = (table, rings) => inTurn(table, rings, async (shapes) => {
	const key = shapes + '@' + overlayLoadedVersion(table);
	if (key === currentOverlay[table]) return;
	const ks = new Set();
	for (const ring of rings) {
		const rows = await query(`SELECT DISTINCT lon5, lat5, ${POINT_KEY} AS k FROM ${table} WHERE ${box(ring, 'lon5', 'lat5', 1e5)}`);
		for (const r of rows) if (inside([r.lon5 / 1e5, r.lat5 / 1e5], ring)) ks.add(r.k);
	}
	await query(`CREATE OR REPLACE TABLE ${table}_custom AS SELECT unnest([${ks.size ? [...ks].join(',') : 'NULL'}]::BIGINT[]) AS k`);
	currentOverlay[table] = key;
});
