// The chart pages' numbers: people hurt per month, by person type and by the vehicle held responsible,
// for the city, a borough, an area or a drawn shape. The same rows the old chart SQL gave
// (tests/old/chart-sql.js), made from the totals and from the area's own crash files.
import { HARM, VEHICLES, placeTest, vehicleTest } from './crashes.js';
import { monthNumber, monthName } from './plan.js';

/** The chart pages' names for the vehicles, in the order of a crash's `veh` bits. */
const BY = ['car', 'truck', 'motorcycle', 'bike', 'suv', 'busvan', 'scooter', 'other'];
const BICYCLE = 1 << VEHICLES.indexOf('bicycle'), SCOOTER = 1 << VEHICLES.indexOf('scooter');
const WHOLE = 840; // divides by every number of vehicle types from 1 to 8, so shares add up exactly

/**
 * update_blame_allocations (pipeline/build.py): a crash's people are shared out evenly over its motor vehicle
 * types; over the bike types only when no motor vehicle was there; to "other" when no type is given.
 * @returns {number[]} each vehicle's share of WHOLE, in the order of BY
 */
export function blame(veh) {
	const motor = veh & ~(BICYCLE | SCOOTER);
	const to = motor || veh || 1 << VEHICLES.indexOf('other');
	const n = VEHICLES.filter((_, i) => to & (1 << i)).length;
	return VEHICLES.map((_, i) => (to & (1 << i) ? WHOLE / n : 0));
}
const BLAME = Array.from({ length: 256 }, (_, v) => blame(v));

/** Months of sums: add(month, vehicles, eight counts, crashes), then rows(). */
function book() {
	const months = new Map();
	return {
		add(m, veh, h, crashes) {
			let row = months.get(m);
			if (!row) months.set(m, (row = { crashes: 0, h: HARM.map(() => 0), by: BY.map(() => HARM.map(() => 0)) }));
			row.crashes += crashes;
			for (let i = 0; i < 8; i++) row.h[i] += h[i];
			BLAME[veh].forEach((share, v) => { if (share) for (let i = 2; i < 8; i++) row.by[v][i] += h[i] * share; });
		},
		rows: () => [...months].sort((a, b) => a[0] - b[0]).map(([m, { crashes, h, by }]) => {
			const out = { year_month: monthName(m), total_crashes: crashes };
			for (let i = 2; i < 8; i++) {
				out[HARM[i]] = h[i];
				BY.forEach((v, k) => (out[`${HARM[i]}_by${v}`] = by[k][i] / WHOLE));
			}
			out.persons_injured = h[2] + h[4] + h[6];
			out.persons_killed = h[3] + h[5] + h[7];
			// NYPD's people of no stated type ("Unknown" on the map): its person total less the three types (#74)
			out.unknown_injured = h[0] - out.persons_injured;
			out.unknown_killed = h[1] - out.persons_killed;
			return out;
		})
	};
}

/** The city or a borough, from its totals file. */
export function totalsMonths(t, vehicles) {
	const ok = vehicleTest(vehicles), base = monthNumber(t.from), b = book();
	t.month.forEach((m, i) => { if (ok(t.veh[i])) b.add(base + m, t.veh[i], t.sums.map((s) => s[i]), t.crashes[i]); });
	return b.rows();
}

/** One area or drawn shape, from crash packs that hold all its crashes that hurt someone. */
export function areaMonths(packs, area, vehicles) {
	const ok = vehicleTest(vehicles), b = book();
	for (const pack of packs) {
		const { n, month, veh, harm } = pack.columns, base = monthNumber(pack.meta.from);
		const place = placeTest(pack, area, 1e7);
		// the charts leave out a neighborhood's crashes in no borough (sqlExcludeBorough)
		const out = area.geo === 'neighborhood' ? pack.meta.areas.map((a) => !a[0]) : [];
		for (let i = 0, r = 0; i < n.length; i++) {
			const end = r + n[i];
			if (place(i) && !out[pack.columns.area[i]]) for (; r < end; r++) if (ok(veh[r])) b.add(base + month[r], veh[r], pack.meta.harms[harm[r]], 1);
			r = end;
		}
	}
	return b.rows();
}

/** The Rank page: every area's months, up to the newest month with a crash of these vehicles, 25 months in all.
 * An area with a crash that hurt nobody keeps its month, at 0. */
export function rankMonths(t, vehicles) {
	const ok = vehicleTest(vehicles), base = monthNumber(t.from), books = t.ids.map(book);
	const [areas, months, bits] = t.seen;
	const newest = Math.max(...months.filter((_, i) => seenTest(vehicles)(bits[i])));
	areas.forEach((a, i) => { if (seenTest(vehicles)(bits[i]) && months[i] >= newest - 24) books[a].add(base + months[i], 0, HARM.map(() => 0), 0); });
	let a = 0;
	t.area.forEach((d, i) => {
		a += d;
		if (t.month[i] >= newest - 24 && ok(t.veh[i])) books[a].add(base + t.month[i], t.veh[i], t.sums.map((s) => s[i]), 0);
	});
	return t.ids.map((id, i) => ({ id, rows: books[i].rows() }));
}

/** Did an area have a crash with one of these vehicle types? `bits` adds up its crashes' types. */
export const seenTest = (vehicles) => {
	const ok = vehicleTest(vehicles);
	return (bits) => bits !== 0 && ok(bits);
};
