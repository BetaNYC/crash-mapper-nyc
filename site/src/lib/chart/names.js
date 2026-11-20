// Area names on the chart pages: the key each area is stored and shared under, and the words
// shown for it. Kept free of imports that need a browser, so the tests can load it in Node.

import { areaLabel } from '../areas.js';
import { BORO_NAME } from '../address.js';

/** Borough of a community board, from its first digit (101 Manhattan ... 595 Staten Island). */
const CB_BORO = (id) => `CASE LEFT(${id}, 1) WHEN '1' THEN 'Manhattan' WHEN '2' THEN 'Bronx'
      WHEN '3' THEN 'Brooklyn' WHEN '4' THEN 'Queens' WHEN '5' THEN 'Staten Island' END`;

/** Borough of an NYPD precinct, from its number (Manhattan 1-34, Bronx 40-52, Brooklyn 60-94,
 * Queens 100-115, Staten Island 120-123). */
const PCT_BORO = (n) => `CASE WHEN ${n} <= 34 THEN 'Manhattan' WHEN ${n} <= 52 THEN 'Bronx'
      WHEN ${n} <= 94 THEN 'Brooklyn' WHEN ${n} <= 115 THEN 'Queens' ELSE 'Staten Island' END`;

/** Precinct borough in JS, the same ranges as PCT_BORO. */
export function precinctBorough(n) {
	return n <= 34 ? 'Manhattan' : n <= 52 ? 'Bronx' : n <= 94 ? 'Brooklyn' : n <= 115 ? 'Queens' : 'Staten Island';
}

/**
 * sqlNameField: the area's key in the charts and in shared links ("Queens, Community Board 401").
 * CHANGED: the original takes the borough from NYPD's borough field on each crash. A few crashes
 * carry the wrong borough for their board or precinct, which split one area into two (board 401
 * showed as "Queens" and "Bronx", #47). The borough now comes from the area's own number.
 */
export function nameField(geo) {
	const prefix = { community_board: 'Community Board', city_council: 'City Council', assembly: 'Assembly District',
		senate: 'Senate District', nypd_precinct: 'NYPD Precinct' }[geo] ?? '';
	const id = `CAST(CAST(${geo} AS INTEGER) AS VARCHAR)`;
	if (geo === 'community_board') return `CONCAT(${CB_BORO(id)}, ', ${prefix} ', ${id})`;
	if (geo === 'nypd_precinct') return `CONCAT(${PCT_BORO(`CAST(${geo} AS INTEGER)`)}, ', ${prefix} ', ${id})`;
	if (geo === 'borough') return 'borough'; // already 'Manhattan', 'Staten Island'
	if (geo === 'intersection') return 'intersection'; // already "BOROUGH, NAME|id" (sqlIntersection)
	if (prefix) return `CONCAT('${prefix}', ' ', ${id})`;
	return geo;
}

/**
 * The key a link should have used. Links made before #47 can name a split-off area such as
 * "Bronx, Community Board 401"; this gives "Queens, Community Board 401". Other keys pass through.
 */
export function canonicalKey(geo, key) {
	if (!key || (geo !== 'community_board' && geo !== 'nypd_precinct')) return key;
	const n = String(key).match(/(\d+)$/)?.[1];
	if (!n) return key;
	if (geo === 'community_board') return BORO_NAME[+n[0]] ? `${BORO_NAME[+n[0]]}, Community Board ${n}` : key;
	return `${precinctBorough(+n)}, NYPD Precinct ${n}`;
}

/** The words shown for an area: the same labels as the map's menus where the map has them. */
export function label(geo, key) {
	if (!key) return key;
	const s = String(key);
	if (geo === 'intersection') return s.split('|')[0];
	const n = s.match(/(\d+)$/)?.[1];
	if (geo === 'community_board' && n) return areaLabel('community_board', { identifier: n }); // "Queens 1 (QN01)"
	if (geo === 'nypd_precinct' && n) return `Precinct ${n} (${precinctBorough(+n)})`;
	return s;
}
