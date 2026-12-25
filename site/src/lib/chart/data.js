// Data for the chart views (Trend, Vehicle, Compare, Rank), ported from
// nyc-crash-mapper-chart-view src/common/sqlQueries.js and reduxSelectors.js.
// CHANGED: the original sums every crash on CARTO per request. Ours reads chart.parquet, which the
// pipeline already summed per month and area (pipeline/build.py), keeping the vehicle flags so
// the vehicle filter gives the same answer.
import { query, registerExtra } from '../db.js';
import { nameField, label, typeName } from './names.js';
export { label };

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
	citywide: 'Citywide', manhattan: 'Manhattan', bronx: 'The Bronx',
	brooklyn: 'Brooklyn', queens: 'Queens', 'staten island': 'Staten Island'
};

let loading, loadingIx;
/** Load chart.parquet once into the table `chart`. */
export function loadChart(url) {
	loading ??= registerExtra('chart.parquet', url, 'chart');
	return loading;
}
/** The intersections' monthly sums, one row per crash and circle, so a crash inside two
 * overlapping circles counts for both (#63). Loaded only when Intersection is chosen. */
export function loadChartIx(url) {
	loadingIx ??= registerExtra('chart_ix.parquet', url, 'chart_ix');
	return loadingIx;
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
export const loadBlame = (url) => registerExtra('blame.parquet', url, 'blame');

/** Run a chart query; SUM() comes back as numbers. */
export const run = (sql) => query(sql);

/** The person types, as Chart Options lists them. "unknown" is NYPD's people of no stated type (#74). */
export const TYPES = ['cyclist', 'motorist', 'pedestrian', 'unknown'];

/** filterTypeFieldsSelector: the columns that count for the chosen crash types. Unknown people
 * have no *_by<vehicle> columns: NYPD's data does not say which vehicle hurt them. */
export function typeFields(filterType) {
	const out = [];
	for (const [harm, h] of [['injury', 'injured'], ['fatality', 'killed']])
		for (const p of TYPES)
			if (filterType[harm][p]) out.push(`${p}_${h}`, ...(p === 'unknown' ? [] : VEHICLES.map((v) => `${p}_${h}_by${v}`)));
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

/** entityTypeDisplay: now the plain name ("community board", "City Council district"), #50. */
export const typeDisplay = (geo) => typeName(geo);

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
