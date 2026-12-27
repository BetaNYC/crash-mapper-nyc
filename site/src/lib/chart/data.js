// Data for the chart views (Trend, Vehicle, Compare, Rank), ported from
// nyc-crash-mapper-chart-view src/common/sqlQueries.js and reduxSelectors.js.
// CHANGED: the original sums every crash on CARTO per request. Ours adds up small files made ahead of
// time (src/lib/data/months.js), with the vehicle types kept so the vehicle filter gives the same answer.
import { label, typeName } from './names.js';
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
