// The chart pages' old SQL, kept as the answer key like sql.js.
import { BLAME } from '../../src/lib/chart/data.js';

/** The blame columns the pages show: shares of a crash's people, per vehicle type. */
export const SHARES = BLAME.filter((c) => !c.startsWith('persons'));

/** vehicleFilterClause, line for line. */
function vehicleClause(v) {
	const any = [];
	for (const k of ['car', 'truck', 'motorcycle', 'bicycle', 'suv', 'busvan', 'scooter']) if (v[k]) any.push(`hasvehicle_${k}`);
	if (v.other)
		any.push(`hasvehicle_other OR (NOT hasvehicle_car AND NOT hasvehicle_truck AND NOT hasvehicle_motorcycle AND
      NOT hasvehicle_bicycle AND NOT hasvehicle_suv AND NOT hasvehicle_busvan AND NOT hasvehicle_scooter AND NOT hasvehicle_other)`);
	return any.length ? `(${any.join(' OR ')})` : 'TRUE';
}

/** sqlExcludeBorough. CHANGED: boards and precincts take their borough from their own number now
 * (names.js), so the 152 crashes with no NYPD borough are no longer left out of them. */
const excludeNoBorough = (geo) => (geo === 'neighborhood' ? `borough IS NOT NULL AND borough != ''` : 'TRUE');

const SUMS = `
  SUM(crashes) AS total_crashes,
  SUM(number_of_cyclist_injured) AS cyclist_injured, SUM(number_of_cyclist_killed) AS cyclist_killed,
  SUM(number_of_motorist_injured) AS motorist_injured, SUM(number_of_motorist_killed) AS motorist_killed,
  SUM(number_of_pedestrian_injured) AS pedestrian_injured, SUM(number_of_pedestrian_killed) AS pedestrian_killed,
  SUM(number_of_pedestrian_injured + number_of_cyclist_injured + number_of_motorist_injured) AS persons_injured,
  SUM(number_of_pedestrian_killed + number_of_cyclist_killed + number_of_motorist_killed) AS persons_killed,
  -- NYPD's people of no stated type ("Unknown" on the map): its person total minus the three types.
  -- CHANGED: the original chart view left them out, so its totals read lower than the map (#74).
  SUM(number_of_persons_injured - (number_of_pedestrian_injured + number_of_cyclist_injured + number_of_motorist_injured)) AS unknown_injured,
  SUM(number_of_persons_killed - (number_of_pedestrian_killed + number_of_cyclist_killed + number_of_motorist_killed)) AS unknown_killed,
  year || '-' || LPAD(CAST(month AS VARCHAR), 2, '0') AS year_month,
  ${BLAME.map((c) => `SUM(${c}) AS ${c}`).join(',\n  ')}`;

/** sqlCitywide: every crash, mapped or not. */
export const citywideSQL = (vehicle) =>
	`SELECT ${SUMS} FROM chart WHERE ${vehicleClause(vehicle)} GROUP BY year, month ORDER BY year, month`;

/** sqlByGeo: one row per area per month; the area name is in the column named after the geo. */
export function byGeoSQL(geo, vehicle) {
	const nf = nameField(geo);
	return `SELECT ${nf} AS ${geo}, ${SUMS} FROM ${geo === 'intersection' ? 'chart_ix' : 'chart'}
    WHERE has_geom AND ${geo} IS NOT NULL AND CAST(${geo} AS VARCHAR) != '' AND ${excludeNoBorough(geo)} AND ${vehicleClause(vehicle)}
    GROUP BY year, month, ${nf} ORDER BY year_month, ${nf}`;
}

/** sqlCustomGeography: monthly sums for the crashes inside one drawn area, 0 or 1 (custom_ids, lib/custom.js),
 * from the crashes table plus the per-crash blame columns in blame.parquet. */
export function customSQL(vehicle, area) {
	const sums = SUMS.replace('SUM(crashes) AS total_crashes', 'COUNT(*) AS total_crashes').replace(/number_of_/g, 'c.number_of_');
	return `SELECT ${sums} FROM crashes_all_prod_v2 c LEFT JOIN blame b USING (cartodb_id)
    WHERE c.cartodb_id IN (SELECT cartodb_id FROM custom_ids WHERE area = ${+area}) AND ${vehicleClause(vehicle)}
    GROUP BY year, month ORDER BY year, month`;
}


/** Borough of a community board, from its first digit (101 Manhattan ... 595 Staten Island). */
const CB_BORO = (id) => `CASE LEFT(${id}, 1) WHEN '1' THEN 'Manhattan' WHEN '2' THEN 'Bronx'
      WHEN '3' THEN 'Brooklyn' WHEN '4' THEN 'Queens' WHEN '5' THEN 'Staten Island' END`;

/** Borough of an NYPD precinct, from its number (Manhattan 1-34, Bronx 40-52, Brooklyn 60-94,
 * Queens 100-116, Staten Island 120-123; the 116th opened in 2025 and is in NYC Planning's 26c lines, #82). */
const PCT_BORO = (n) => `CASE WHEN ${n} <= 34 THEN 'Manhattan' WHEN ${n} <= 52 THEN 'Bronx'
      WHEN ${n} <= 94 THEN 'Brooklyn' WHEN ${n} <= 116 THEN 'Queens' ELSE 'Staten Island' END`;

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

