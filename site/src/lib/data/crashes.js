// The crash map's counting, in memory: which crashes the filters keep, the dots, the totals, the
// contributing factors and the CSV. It answers what the site's old SQL answered (tests/old/sql.js);
// tests/same_numbers.py compares the two on thousands of random questions.
import { inside } from '../drawn.js';
import { monthNumber, monthName } from './plan.js';

/** Bit n of a crash's `veh` (pipeline/build_packs.py VEHICLES). */
export const VEHICLES = ['car', 'truck', 'motorcycle', 'bicycle', 'suv', 'busvan', 'scooter', 'other'];
const OTHER = 128;
/** A crash's eight counts, in the order of `harm` and of the totals' `sums`. */
export const HARM = ['persons_injured', 'persons_killed', 'pedestrian_injured', 'pedestrian_killed', 'cyclist_injured', 'cyclist_killed', 'motorist_injured', 'motorist_killed'];
/** Where each boundary type is in a place's areas; the last one, intersections, is a list. */
const GEOS = ['borough', 'community_board', 'city_council', 'neighborhood', 'nypd_precinct', 'assembly', 'senate'];

/** filterByTypeWhereClause: does a crash with these eight counts pass the crash type buttons? */
export function typeTest({ injury, fatality, noInjuryFatality }) {
	const kinds = [['pedestrian', 2], ['cyclist', 4], ['motorist', 6]];
	const inj = kinds.filter(([k]) => injury[k]).map(([, i]) => i), kil = kinds.filter(([k]) => fatality[k]).map(([, i]) => i + 1);
	if (inj.length || kil.length) {
		// All three of one harm on, and any of the other: people of no stated type count too, as on the original.
		const injured = inj.length === 3 && kil.length ? [0] : inj, killed = kil.length === 3 && inj.length ? [1] : kil;
		const cols = [...injured, ...killed];
		return (h) => cols.some((i) => h[i] > 0);
	}
	return noInjuryFatality ? (h) => h.every((n) => n === 0) : () => true;
}

/** Which crash files a choice of crash types can count from: hurt someone, or nobody. */
export function sourcesFor({ injury, fatality, noInjuryFatality }) {
	const any = ['cyclist', 'motorist', 'pedestrian'].some((k) => injury[k] || fatality[k]);
	return any ? ['hurt'] : noInjuryFatality ? ['none'] : ['hurt', 'none'];
}

/** filterByVehicleWhereClause: `other` also takes crashes with no vehicle type at all; none on = every crash. */
export function vehicleTest(v) {
	const mask = VEHICLES.reduce((m, k, i) => (v[k] ? m | (1 << i) : m), 0);
	if (!mask) return () => true;
	return (veh) => ((veh || OTHER) & mask) !== 0;
}

/** Which places of a pack are in the area picked or drawn. `areas`, `lon`, `lat` are the pack's own; k turns
 * its whole numbers into degrees. */
export function placeTest(pack, p, k) {
	const { area, lon, lat } = pack.columns;
	if (p.geo === 'custom') {
		if (!p.lngLats?.length) return () => true;
		const off = new Set(pack.columns.off ?? []);
		const rings = p.lngLats.map((ring) => {
			const xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]);
			return { ring, w: Math.min(...xs), e: Math.max(...xs), s: Math.min(...ys), n: Math.max(...ys) };
		});
		return (i) => {
			if (off.has(i)) return false;
			const x = lon[i] / k, y = lat[i] / k;
			return rings.some((r) => x >= r.w && x <= r.e && y >= r.s && y <= r.n && inside([x, y], r.ring));
		};
	}
	if (p.geo === 'citywide' || !p.identifier) return () => true;
	const id = String(p.identifier), at = GEOS.indexOf(p.geo);
	const ok = pack.meta.areas.map((a) => (p.geo === 'borough' ? a[0].toLowerCase().includes(id.toLowerCase())
		: p.geo === 'intersection' ? a[GEOS.length].includes(id) : a[at] === id));
	return (i) => ok[area[i]];
}

/** Call `each(place, row)` for every crash in the packs that passes the map's filters. */
export function scan(pack, p, each) {
	const { n, month, veh, harm } = pack.columns;
	const base = monthNumber(pack.meta.from), from = monthNumber(p.startDate) - base, to = monthNumber(p.endDate) - base;
	const okPlace = placeTest(pack, p, 1e7), okType = pack.meta.harms.map(typeTest(p.filterType));
	const vt = vehicleTest(p.filterVehicle), okVeh = Array.from({ length: 256 }, (_, v) => vt(v));
	for (let i = 0, r = 0; i < n.length; i++) {
		const end = r + n[i];
		if (okPlace(i)) for (; r < end; r++) if (month[r] >= from && month[r] <= to && okVeh[veh[r]] && okType[harm[r]]) each(i, r);
		r = end;
	}
}

const zero = () => ({ total_crashes: 0, cyclist_injured: 0, cyclist_killed: 0, motorist_injured: 0, motorist_killed: 0, pedestrian_injured: 0,
	pedestrian_killed: 0, other_injured: 0, other_killed: 0, persons_injured: 0, persons_killed: 0 });
/** Add `n` crashes' eight counts to a row of totals. "Other" is NYPD's person total less the three types. */
function add(o, h, n) {
	o.total_crashes += n;
	HARM.forEach((k, i) => (o[k] += h[i]));
	o.other_injured += h[0] - h[2] - h[4] - h[6];
	o.other_killed += h[1] - h[3] - h[5] - h[7];
}
const factorRows = (counts) => [...counts].filter(([, n]) => n).map(([factor, count_factor]) => ({ count_factor, factor }))
	.sort((a, b) => b.count_factor - a.count_factor || (a.factor < b.factor ? -1 : 1));

/**
 * The map's whole answer: { rows, stats, factors }. rows: one per place and pair of street names, as the
 * original groups them, deaths last so they draw on top. stats and factors count unmapped crashes too.
 */
export function mapAnswer(packs, p) {
	const stats = zero(), groups = new Map(), factors = new Map();
	for (const pack of packs) {
		const { lon, lat, on, cross, harm, list } = pack.columns;
		const { streets, harms, lists } = pack.meta, off = new Set(pack.columns.off);
		const listed = new Uint32Array(lists.length);
		let last = -1, group = null;
		scan(pack, p, (i, r) => {
			const h = harms[harm[r]];
			add(stats, h, 1);
			listed[list[r]]++;
			if (i !== last) {
				last = i;
				group = null;
				if (!off.has(i)) {
					const key = `${lon[i]}|${lat[i]}|${streets[on[i]]}|${streets[cross[i]]}`;
					group = groups.get(key);
					if (!group) groups.set(key, (group = { latitude: lat[i] / 1e7, longitude: lon[i] / 1e7, on_street_name: streets[on[i]], cross_street_name: streets[cross[i]], ...zero() }));
				}
			}
			if (group) add(group, h, 1);
		});
		listed.forEach((n, i) => { if (n) for (const f of lists[i]) factors.set(pack.meta.factors[f], (factors.get(pack.meta.factors[f]) ?? 0) + n); });
	}
	const order = (g) => (g.persons_killed > 0 ? 3 : g.persons_injured > 0 ? 2 : g.total_crashes > 11 ? 1 : 0);
	return { rows: [...groups.values()].sort((a, b) => order(a) - order(b)), stats, factors: factorRows(factors) };
}

/** The same stats and factors from packs/totals/<citywide or a borough>.json: any dates, no crash file. */
export function totalsAnswer(t, p) {
	const base = monthNumber(t.from), from = monthNumber(p.startDate) - base, to = monthNumber(p.endDate) - base;
	const okType = typeTest(p.filterType), okVeh = vehicleTest(p.filterVehicle);
	const flags = Array.from({ length: 256 }, (_, f) => okType(HARM.map((_, i) => (f >> i) & 1)));
	const stats = zero();
	const ok = t.month.map((m, i) => m >= from && m <= to && flags[t.flags[i]] && okVeh(t.veh[i]));
	ok.forEach((yes, i) => { if (yes) add(stats, t.sums.map((s) => s[i]), t.crashes[i]); });
	const factors = new Map();
	for (const [f, [rows, n]] of Object.entries(t.factors)) {
		let i = 0, sum = 0;
		rows.forEach((d, k) => { i += d; if (ok[i]) sum += n[k]; });
		factors.set(f, sum);
	}
	return { stats, factors: factorRows(factors) };
}

const CSV = ['cartodb_id', 'socrata_id', 'on_street_name', 'cross_street_name', 'date_time', 'latitude', 'longitude', 'borough', 'zip_code', 'crash_count',
	...['cyclist', 'motorist', 'pedestrian', 'persons'].flatMap((k) => [`number_of_${k}_injured`, `number_of_${k}_killed`]), 'contributing_factors', 'vehicle_types'];
const HARM_CSV = [4, 5, 6, 7, 2, 3, 0, 1];
const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const hex = (hash, r) => Array.from(hash.subarray(r * 16, r * 16 + 16), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * "Download Data": the crashes the map counts, oldest first, as pieces of one CSV file; [] when there are none.
 * @param {any[]} packs @param {any[]} extras the packs' hurtx / nonex files, in the same order
 */
export function csvParts(packs, extras, p) {
	const lines = [];
	packs.forEach((pack, k) => {
		const { lon, lat, on, cross, area, month, harm, list } = pack.columns;
		const { streets, areas, harms, lists, factors } = pack.meta, x = extras[k], base = monthNumber(pack.meta.from);
		const none = new Set(pack.columns.nopoint), listed = lists.map((l) => cell(l.map((f) => factors[f]).join(','))), vehs = x.meta.vehs.map(cell);
		scan(pack, p, (i, r) => {
			const at = x.columns.minute[r], two = (n) => String(n).padStart(2, '0');
			lines.push([x.columns.id[r], [x.columns.id[r], x.meta.socrata ? cell(x.meta.socrata[r]) : hex(x.columns.hash, r), cell(streets[on[i]]), cell(streets[cross[i]]),
				`${monthName(base + month[r])}-${two(Math.floor(at / 1440) + 1)}T${two(Math.floor(at / 60) % 24)}:${two(at % 60)}:00Z`,
				...(none.has(i) ? ['', ''] : [lat[i] / 1e7, lon[i] / 1e7]), areas[area[i]][0], x.meta.zips[x.columns.zip[r]], 1,
				...HARM_CSV.map((c) => harms[harm[r]][c]), listed[list[r]], vehs[x.columns.veh[r]]].join(',')]);
		});
	});
	if (!lines.length) return [];
	lines.sort((a, b) => a[0] - b[0]);
	const parts = [CSV.join(',')];
	// pieces, because one string of every crash since 2012 is longer than a browser allows
	for (let i = 0; i < lines.length; i += 50000) parts.push('\n' + lines.slice(i, i + 50000).map((l) => l[1]).join('\n'));
	return parts;
}
