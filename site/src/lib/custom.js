// Custom Area: a polygon the user draws. The original sends it to PostGIS as
// ST_Contains(ST_GeomFromText('POLYGON((...))'), the_geom) (map sql_queries.js
// filterByCustomAreaClause, chart sqlCustomGeography).
// CHANGED: no spatial extension in the browser. We pick the crashes inside the polygon once
// (bounding box in DuckDB, then a point-in-polygon test here) and keep their ids in the table
// custom_ids, which every query then filters on.
import { query, loadedVersion, overlayLoadedVersion } from './db.js';
import { POINT_KEY } from './parking.js';

/** Ray casting; ring is [[lng, lat], ...]. */
export function inside([x, y], ring) {
	let hit = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j];
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
	}
	return hit;
}

let current = '';
/** Fill custom_ids with the crashes inside lngLats. Returns how many. */
export async function setCustomArea(lngLats) {
	const key = JSON.stringify(lngLats) + '@' + loadedVersion(); // redo when more years load
	if (key === current) return null;
	const xs = lngLats.map((p) => p[0]), ys = lngLats.map((p) => p[1]);
	const rows = await query(`SELECT cartodb_id, longitude, latitude FROM crashes_all_prod_v2
    WHERE has_geom AND longitude BETWEEN ${Math.min(...xs)} AND ${Math.max(...xs)}
      AND latitude BETWEEN ${Math.min(...ys)} AND ${Math.max(...ys)}`);
	const ids = rows.filter((r) => inside([r.longitude, r.latitude], lngLats)).map((r) => r.cartodb_id);
	await query(`CREATE OR REPLACE TABLE custom_ids AS SELECT unnest([${ids.length ? ids.join(',') : 'NULL'}]::INTEGER[]) AS cartodb_id`);
	current = key;
	return ids.length;
}

/** WHERE clause for crashes inside the drawn area. */
export const customWhere = 'AND cartodb_id IN (SELECT cartodb_id FROM custom_ids)';

const currentOverlay = /** @type {Record<string, string>} */ ({});
/** The same for a map overlay's points (#36 parking, #84 summons): their keys go in <table>_custom. */
export async function setOverlayCustomArea(table, lngLats) {
	const key = JSON.stringify(lngLats) + '@' + overlayLoadedVersion(table);
	if (key === currentOverlay[table]) return null;
	const xs = lngLats.map((p) => p[0]), ys = lngLats.map((p) => p[1]);
	const rows = await query(`SELECT DISTINCT lon5, lat5, ${POINT_KEY} AS k FROM ${table}
    WHERE lon5 BETWEEN ${Math.floor(Math.min(...xs) * 1e5)} AND ${Math.ceil(Math.max(...xs) * 1e5)}
      AND lat5 BETWEEN ${Math.floor(Math.min(...ys) * 1e5)} AND ${Math.ceil(Math.max(...ys) * 1e5)}`);
	const ks = rows.filter((r) => inside([r.lon5 / 1e5, r.lat5 / 1e5], lngLats)).map((r) => r.k);
	await query(`CREATE OR REPLACE TABLE ${table}_custom AS SELECT unnest([${ks.length ? ks.join(',') : 'NULL'}]::BIGINT[]) AS k`);
	currentOverlay[table] = key;
	return ks.length;
}

/** Illegal parking (#36). */
export const setParkingCustomArea = (lngLats) => setOverlayCustomArea('parking', lngLats);
