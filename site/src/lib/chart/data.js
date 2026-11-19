// Data for the chart views (Trend, Vehicle, Compare, Rank), ported from
// nyc-crash-mapper-chart-view src/common/sqlQueries.js and reduxSelectors.js.
// CHANGED: the original sums every crash on CARTO per request. Ours reads chart.parquet, which the
// pipeline already summed per month and area (pipeline/build.py), keeping the vehicle flags so
// the vehicle filter gives the same answer.
import { query, registerExtra } from '../db.js';

export const VEHICLES = ['bike', 'scooter', 'motorcycle', 'busvan', 'car', 'suv', 'truck', 'other'];
const PERSONS = ['cyclist', 'motorist', 'pedestrian', 'persons'];
const HARMS = ['injured', 'killed'];
/** detailSelectQuery: the *_by<vehicle> blame columns */
export const BLAME = VEHICLES.flatMap((v) => PERSONS.flatMap((p) => HARMS.map((h) => `${p}_${h}_by${v}`)));

export const GEO_LABELS = [
	['borough', 'Borough'], ['community_board', 'Community Board'], ['city_council', 'City Council'],
	['assembly', 'Assembly District'], ['senate', 'Senate District'], ['neighborhood', 'Neighborhood (NTA)'],
	['nypd_precinct', 'NYPD Precinct'], ['intersection', 'Intersection']
];
export const REFERENCE_NAMES = {
	citywide: 'Citywide', custom: 'Custom Geography', manhattan: 'Manhattan', bronx: 'The Bronx',
	brooklyn: 'Brooklyn', queens: 'Queens', 'staten island': 'Staten Island'
};

let loading;
/** Load chart.parquet once into the table `chart`. */
export function loadChart(url) {
	loading ??= registerExtra('chart.parquet', url, 'chart');
	return loading;
}

/** vehicleFilterClause, line for line. */
function vehicleClause(v) {
	const any = [];
	for (const k of ['car', 'truck', 'motorcycle', 'bicycle', 'suv', 'busvan', 'scooter']) if (v[k]) any.push(`hasvehicle_${k}`);
	if (v.other)
		any.push(`hasvehicle_other OR (NOT hasvehicle_car AND NOT hasvehicle_truck AND NOT hasvehicle_motorcycle AND
      NOT hasvehicle_bicycle AND NOT hasvehicle_suv AND NOT hasvehicle_busvan AND NOT hasvehicle_scooter AND NOT hasvehicle_other)`);
	return any.length ? `(${any.join(' OR ')})` : 'TRUE';
}

/** sqlNameField: the area's display name, which is also its key in the charts. */
function nameField(geo) {
	const prefix = { community_board: 'Community Board', city_council: 'City Council', assembly: 'Assembly District',
		senate: 'Senate District', nypd_precinct: 'NYPD Precinct' }[geo] ?? '';
	const id = `CAST(CAST(${geo} AS INTEGER) AS VARCHAR)`;
	if (geo === 'community_board' || geo === 'nypd_precinct')
		return `CASE WHEN borough != '' THEN CONCAT(borough, ', ', '${prefix}', ' ', ${id}) ELSE CONCAT(' No Borough, ', '${prefix}', ' ', ${id}) END`;
	if (geo === 'borough') return 'borough'; // already 'Manhattan', 'Staten Island'
	if (geo === 'intersection') return 'intersection'; // already "BOROUGH, NAME|id" (sqlIntersection)
	if (prefix) return `CONCAT('${prefix}', ' ', ${id})`;
	return geo;
}
/** sqlExcludeBorough */
const excludeNoBorough = (geo) =>
	['community_board', 'neighborhood', 'nypd_precinct'].includes(geo) ? `borough IS NOT NULL AND borough != ''` : 'TRUE';

const SUMS = `
  SUM(crashes) AS total_crashes,
  SUM(number_of_cyclist_injured) AS cyclist_injured, SUM(number_of_cyclist_killed) AS cyclist_killed,
  SUM(number_of_motorist_injured) AS motorist_injured, SUM(number_of_motorist_killed) AS motorist_killed,
  SUM(number_of_pedestrian_injured) AS pedestrian_injured, SUM(number_of_pedestrian_killed) AS pedestrian_killed,
  SUM(number_of_pedestrian_injured + number_of_cyclist_injured + number_of_motorist_injured) AS persons_injured,
  SUM(number_of_pedestrian_killed + number_of_cyclist_killed + number_of_motorist_killed) AS persons_killed,
  year || '-' || LPAD(CAST(month AS VARCHAR), 2, '0') AS year_month,
  ${BLAME.map((c) => `SUM(${c}) AS ${c}`).join(',\n  ')}`;

/** sqlCitywide: every crash, mapped or not. */
export const citywideSQL = (vehicle) =>
	`SELECT ${SUMS} FROM chart WHERE ${vehicleClause(vehicle)} GROUP BY year, month ORDER BY year, month`;

/** sqlByGeo: one row per area per month; the area name is in the column named after the geo. */
export function byGeoSQL(geo, vehicle) {
	const nf = nameField(geo);
	return `SELECT ${nf} AS ${geo}, ${SUMS} FROM chart
    WHERE has_geom AND ${geo} IS NOT NULL AND CAST(${geo} AS VARCHAR) != '' AND ${excludeNoBorough(geo)} AND ${vehicleClause(vehicle)}
    GROUP BY year, month, ${nf} ORDER BY year_month, ${nf}`;
}

/** sqlCustomGeography: monthly sums for the crashes inside the drawn area (custom_ids, lib/custom.js),
 * from the crashes table plus the per-crash blame columns in blame.parquet. */
export function customSQL(vehicle) {
	const sums = SUMS.replace('SUM(crashes) AS total_crashes', 'COUNT(*) AS total_crashes').replace(/number_of_/g, 'c.number_of_');
	return `SELECT ${sums} FROM crashes_all_prod_v2 c LEFT JOIN blame b USING (cartodb_id)
    WHERE c.cartodb_id IN (SELECT cartodb_id FROM custom_ids) AND ${vehicleClause(vehicle)}
    GROUP BY year, month ORDER BY year, month`;
}
export const loadBlame = (url) => registerExtra('blame.parquet', url, 'blame');

/** Run a chart query; SUM() comes back as numbers. */
export const run = (sql) => query(sql);

/** filterTypeFieldsSelector: the columns that count for the chosen crash types. */
export function typeFields(filterType) {
	const out = [];
	for (const [harm, h] of [['injury', 'injured'], ['fatality', 'killed']])
		for (const p of ['cyclist', 'motorist', 'pedestrian'])
			if (filterType[harm][p]) out.push(`${p}_${h}`, ...VEHICLES.map((v) => `${p}_${h}_by${v}`));
	return out;
}

/** reduceValuesByType: per month, the sum of the chosen types (count), plus those columns. */
export function byType(values, fields) {
	return values.map((cur) => {
		const o = { year_month: cur.year_month, count: 0 };
		for (const k of fields) {
			o[k] = cur[k] ?? 0;
			if (!k.includes('_by')) o.count += o[k];
		}
		return o;
	});
}

/** entityNameDisplay: intersections keep a unique "name|id" key; show the name only. */
export const label = (geo, key) => (geo === 'intersection' && key ? String(key).split('|')[0] : key);

/** entityTypeDisplay */
export const typeDisplay = (geo) => (geo === 'nypd_precinct' ? 'NYPD Precinct' : geo.replace(/_/g, ' '));

/** Months from a to b inclusive, as 'YYYY-MM'. */
export function monthsBetween(a, b) {
	const out = [];
	let [y, m] = a.split('-').map(Number);
	const [y2, m2] = b.split('-').map(Number);
	while (y < y2 || (y === y2 && m <= m2)) {
		out.push(`${y}-${String(m).padStart(2, '0')}`);
		if (++m > 12) { m = 1; y++; }
	}
	return out;
}
export function addMonths(ym, n) {
	const [y, m] = ym.split('-').map(Number);
	const d = new Date(Date.UTC(y, m - 1 + n, 1));
	return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtMonth = (ym) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
