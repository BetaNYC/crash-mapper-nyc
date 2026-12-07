// Port of nyc-crash-mapper/src/constants/sql_queries.js from CARTO (PostGIS) to DuckDB.
// Same filters, same output column names. Differences are marked "CHANGED".

const T = 'crashes_all_prod_v2';
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** filterByDateWhereClause: inclusive by year-month. dates are "YYYY-MM". */
/**
 * The month filter as whole days, for labels: YYYY-MM-01 to the end month's last day,
 * or to the newest crash in the data when that comes first.
 * @param {string} start YYYY-MM  @param {string} end YYYY-MM  @param {string} [maxDate] YYYY-MM-DD
 */
export function dayRange(start, end, maxDate = '') {
	if (!start || !end) return ['', ''];
	const last = new Date(Date.UTC(+end.slice(0, 4), +end.slice(5, 7), 0)).toISOString().slice(0, 10);
	return [`${start}-01`, maxDate && maxDate < last ? maxDate : last];
}

export function dateWhere(start, end) {
	const s = start.replace('-', '');
	const e = end.replace('-', '');
	return `(CAST(year AS VARCHAR) || LPAD(CAST(month AS VARCHAR), 2, '0') <= ${q(e)})
      AND (CAST(year AS VARCHAR) || LPAD(CAST(month AS VARCHAR), 2, '0') >= ${q(s)})`;
}

/**
 * filterByTypeWhereClause, line for line.
 * @param {{injury:Record<string,boolean>, fatality:Record<string,boolean>, noInjuryFatality:boolean}} f
 */
export function typeWhere(f) {
	const map = (types, hurt) =>
		Object.keys(types)
			.filter((t) => types[t])
			.map((t) => ` number_of_${t}_${hurt} > 0 `)
			.join('OR');
	const nInj = Object.values(f.injury).filter(Boolean).length;
	const nKil = Object.values(f.fatality).filter(Boolean).length;
	const inj = map(f.injury, 'injured');
	const kil = map(f.fatality, 'killed');
	if (nInj === 3 && nKil === 3) return 'AND (number_of_persons_injured > 0 OR number_of_persons_killed > 0)';
	if (nInj > 0 && nKil === 3) return `AND (${inj} OR number_of_persons_killed > 0)`;
	if (nInj === 3 && nKil > 0) return `AND (number_of_persons_injured > 0 OR ${kil})`;
	if (inj && kil) return `AND (${inj} OR ${kil})`;
	if (inj) return `AND (${inj})`;
	if (kil) return `AND (${kil})`;
	if (f.noInjuryFatality)
		return `AND number_of_cyclist_injured = 0 AND number_of_cyclist_killed = 0 AND
      number_of_motorist_injured = 0 AND number_of_motorist_killed = 0 AND
      number_of_pedestrian_injured = 0 AND number_of_pedestrian_killed = 0 AND
      number_of_persons_injured = 0 AND number_of_persons_killed = 0`;
	return '';
}

/** filterByVehicleWhereClause, line for line. */
export function vehicleWhere(v) {
	const any = [];
	for (const k of ['car', 'truck', 'motorcycle', 'bicycle', 'suv', 'busvan', 'scooter'])
		if (v[k]) any.push(`hasvehicle_${k}`);
	if (v.other)
		any.push(`hasvehicle_other OR (NOT hasvehicle_car AND NOT hasvehicle_truck AND
      NOT hasvehicle_motorcycle AND NOT hasvehicle_bicycle AND NOT hasvehicle_suv AND
      NOT hasvehicle_busvan AND NOT hasvehicle_scooter AND NOT hasvehicle_other)`);
	return any.length ? `AND (${any.join(' OR ')})` : '';
}

/**
 * filterByIdentifierWhereClause.
 * CHANGED: the original joins to the boundary polygons on every query (ST_Within). The nightly
 * job already stores the same polygon's identifier on each crash, so we filter on that column.
 * Borough keeps the original's ilike match.
 */
export function areaWhere(geo, identifier) {
	if (!identifier) return '';
	if (geo === 'borough') return `AND borough ILIKE ${q('%' + identifier + '%')}`;
	// CHANGED: the original joins to nyc_highcrash_intersections by cartodb_id; the pipeline stores the key.
	// A crash inside two overlapping circles is in both (#63): `intersections` lists every circle.
	if (geo === 'intersection') return `AND list_contains(intersections, ${q(identifier)})`;
	const col = {
		community_board: 'CAST(community_board AS INTEGER)',
		city_council: 'city_council',
		neighborhood: 'neighborhood',
		nypd_precinct: 'CAST(nypd_precinct AS INTEGER)',
		assembly: 'assembly',
		senate: 'senate'
	}[geo];
	return col ? `AND CAST(${col} AS VARCHAR) = ${q(identifier)}` : '';
}

/** The crash map's whole WHERE (dates, person types, vehicles, area). Exported for the injury
 * disks demo (injuries.js), which piles the people of exactly the crashes the dots show. */
export function crashWhere(p) {
	return where(p);
}

function where(p) {
	// Custom Area: lib/custom.js has put the ids of the crashes inside the drawn polygon in custom_ids.
	const area = p.geo === 'custom' ? (p.lngLats?.length ? 'AND cartodb_id IN (SELECT cartodb_id FROM custom_ids)' : '')
		: areaWhere(p.geo, p.identifier);
	return `${dateWhere(p.startDate, p.endDate)}
    ${typeWhere(p.filterType)}
    ${vehicleWhere(p.filterVehicle)}
    ${area}`;
}

/** configureMapSQL. CHANGED: groups on lat/lng (same point as the_geom); has_geom = the_geom IS NOT NULL. */
export function mapSQL(p) {
	return `SELECT * FROM (
    SELECT latitude, longitude, on_street_name, cross_street_name,
      COUNT(crash_count) AS total_crashes,
      SUM(number_of_cyclist_injured) AS cyclist_injured,
      SUM(number_of_cyclist_killed) AS cyclist_killed,
      SUM(number_of_motorist_injured) AS motorist_injured,
      SUM(number_of_motorist_killed) AS motorist_killed,
      SUM(number_of_pedestrian_injured) AS pedestrian_injured,
      SUM(number_of_pedestrian_killed) AS pedestrian_killed,
      SUM(number_of_persons_injured - (number_of_pedestrian_injured + number_of_cyclist_injured + number_of_motorist_injured)) AS other_injured,
      SUM(number_of_persons_killed - (number_of_pedestrian_killed + number_of_cyclist_killed + number_of_motorist_killed)) AS other_killed,
      SUM(number_of_persons_injured) AS persons_injured,
      SUM(number_of_persons_killed) AS persons_killed
    FROM ${T}
    WHERE ${where(p)} AND has_geom
    GROUP BY latitude, longitude, on_street_name, cross_street_name
  ) _
  ORDER BY CASE WHEN persons_killed > 0 THEN 3 WHEN persons_injured > 0 THEN 2
    WHEN total_crashes > 11 THEN 1 ELSE 0 END`;
}

/** configureStatsSQL */
export function statsSQL(p) {
	return `SELECT COUNT(cartodb_id) AS total_crashes,
    SUM(number_of_cyclist_injured) AS cyclist_injured,
    SUM(number_of_cyclist_killed) AS cyclist_killed,
    SUM(number_of_motorist_injured) AS motorist_injured,
    SUM(number_of_motorist_killed) AS motorist_killed,
    SUM(number_of_pedestrian_injured) AS pedestrian_injured,
    SUM(number_of_pedestrian_killed) AS pedestrian_killed,
    SUM(number_of_persons_injured - (number_of_pedestrian_injured + number_of_cyclist_injured + number_of_motorist_injured)) AS other_injured,
    SUM(number_of_persons_killed - (number_of_pedestrian_killed + number_of_cyclist_killed + number_of_motorist_killed)) AS other_killed,
    SUM(number_of_persons_injured) AS persons_injured,
    SUM(number_of_persons_killed) AS persons_killed
  FROM ${T} WHERE ${where(p)}`;
}

/** configureFactorsSQL */
export function factorsSQL(p) {
	return `WITH all_factors AS (SELECT unnest(contributing_factor) AS factor FROM ${T} WHERE ${where(p)})
  SELECT COUNT(factor) AS count_factor, factor FROM all_factors GROUP BY factor ORDER BY count_factor DESC`;
}

/** configureDownloadDataSQL (the_geom left out: lat/lng carry it) */
export function downloadSQL(p) {
	return `SELECT cartodb_id, socrata_id, on_street_name, cross_street_name,
    strftime(date_val, '%Y-%m-%dT%H:%M:%SZ') AS date_time, latitude, longitude, borough, zip_code, crash_count,
    number_of_cyclist_injured, number_of_cyclist_killed, number_of_motorist_injured, number_of_motorist_killed,
    number_of_pedestrian_injured, number_of_pedestrian_killed, number_of_persons_injured, number_of_persons_killed,
    array_to_string(contributing_factor, ',') AS contributing_factors,
    array_to_string(vehicle_type, ',') AS vehicle_types
  FROM ${T} WHERE ${where(p)}`;
}

/** Trend view (chart-view sqlByGeo, simplified): monthly totals. */
export function trendSQL(p) {
	return `SELECT year, month, COUNT(*) AS total_crashes,
    SUM(number_of_persons_injured) AS persons_injured, SUM(number_of_persons_killed) AS persons_killed,
    SUM(number_of_pedestrian_injured) AS pedestrian_injured, SUM(number_of_pedestrian_killed) AS pedestrian_killed,
    SUM(number_of_cyclist_injured) AS cyclist_injured, SUM(number_of_cyclist_killed) AS cyclist_killed,
    SUM(number_of_motorist_injured) AS motorist_injured, SUM(number_of_motorist_killed) AS motorist_killed
  FROM ${T} WHERE ${where(p)} GROUP BY year, month ORDER BY year, month`;
}

export const monthRangeSQL = `SELECT
  min(CAST(year AS VARCHAR) || '-' || LPAD(CAST(month AS VARCHAR), 2, '0')) AS min,
  max(CAST(year AS VARCHAR) || '-' || LPAD(CAST(month AS VARCHAR), 2, '0')) AS max,
  max(date_val) AS max_date FROM ${T}`;

/** Boundary types, as constants/api.js `geos` (minus custom, which is a drawn area, not a boundary). */
export const GEOS = ['citywide', 'borough', 'community_board', 'city_council', 'neighborhood', 'nypd_precinct', 'assembly', 'senate', 'intersection'];
