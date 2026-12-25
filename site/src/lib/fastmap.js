// Fast pure-JS map query engine for single-month compact crash files (data/months/YYYY-MM.json).
// Mirrors site/src/lib/sql.js (mapSQL, statsSQL, factorsSQL) and custom.js (drawn polygon filter)
// so the default 1-month map view — and all filter/area changes on that month — run in milliseconds
// without downloading or starting DuckDB-WASM (~7.8 MB) or a full-year Parquet file (~3.7 MB).
// Kept free of browser-only imports so Node unit tests and parity tests can verify it directly.
import { inside } from './drawn.js';

// Row tuple layout written by pipeline/build.py write_fast_months():
//  0: lat, 1: lon, 2: on_street_idx, 3: cross_street_idx,
//  4: persons_injured, 5: persons_killed,
//  6: pedestrian_injured, 7: pedestrian_killed,
//  8: cyclist_injured, 9: cyclist_killed,
// 10: motorist_injured, 11: motorist_killed,
// 12: factor_idxs[], 13: boro_idx, 14: community_board (int|null), 15: city_council (str|null),
// 16: nta_idx, 17: nypd_precinct (int|null), 18: assembly (str|null), 19: senate (int|null),
// 20: ix_idxs[]|null, 21: vehicle_bitmask, 22: has_geom (0|1)

const VEH_BITS = [
	['car', 1], ['truck', 2], ['motorcycle', 4], ['bicycle', 8],
	['suv', 16], ['busvan', 32], ['scooter', 64]
];

/** Precompute filter predicates for one query pass, matching sql.js typeWhere / vehicleWhere / areaWhere. */
function makeMatcher(data, p) {
	const ft = p.filterType;
	const injCyc = !!ft.injury.cyclist, injMot = !!ft.injury.motorist, injPed = !!ft.injury.pedestrian;
	const kilCyc = !!ft.fatality.cyclist, kilMot = !!ft.fatality.motorist, kilPed = !!ft.fatality.pedestrian;
	const nInj = (injCyc ? 1 : 0) + (injMot ? 1 : 0) + (injPed ? 1 : 0);
	const nKil = (kilCyc ? 1 : 0) + (kilMot ? 1 : 0) + (kilPed ? 1 : 0);
	const noInjFat = !!ft.noInjuryFatality;

	let vehMask = 0;
	for (const [k, bit] of VEH_BITS) if (p.filterVehicle[k]) vehMask |= bit;
	const vehOther = !!p.filterVehicle.other;
	const filterVeh = vehMask !== 0 || vehOther;

	const geo = p.geo;
	const id = p.identifier ? String(p.identifier) : '';
	const rings = geo === 'custom' && p.lngLats?.length ? p.lngLats : null;
	// Precompute bounding boxes for drawn polygons to reject outside points fast.
	const ringBoxes = rings?.map((ring) => {
		let w = 180, s = 90, e = -180, n = -90;
		for (const [x, y] of ring) {
			if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
		}
		return [w, s, e, n, ring];
	}) ?? null;

	let boroLower = '', ntaIdx = -2, ixIdx = -2, numId = NaN;
	if (geo === 'borough' && id) boroLower = id.toLowerCase();
	else if (geo === 'neighborhood' && id) ntaIdx = data.ntas.indexOf(id);
	else if (geo === 'intersection' && id) ixIdx = data.ixs.indexOf(id);
	else if ((geo === 'community_board' || geo === 'nypd_precinct' || geo === 'senate') && id) numId = Number(id);

	return function match(r) {
		// 1. Crash type filter (sql.js typeWhere)
		if (nInj === 3 && nKil === 3) {
			if (!(r[4] > 0 || r[5] > 0)) return false;
		} else if (nInj > 0 || nKil > 0) {
			// sql.js counts people of unknown type only when both groups have something on
			const injOk = nInj === 3 && nKil > 0 ? r[4] > 0 : (injCyc && r[8] > 0) || (injMot && r[10] > 0) || (injPed && r[6] > 0);
			const kilOk = nKil === 3 && nInj > 0 ? r[5] > 0 : (kilCyc && r[9] > 0) || (kilMot && r[11] > 0) || (kilPed && r[7] > 0);
			if (!(injOk || kilOk)) return false;
		} else if (noInjFat) {
			if (r[4] !== 0 || r[5] !== 0 || r[6] !== 0 || r[7] !== 0 || r[8] !== 0 || r[9] !== 0 || r[10] !== 0 || r[11] !== 0) return false;
		}

		// 2. Vehicle filter (sql.js vehicleWhere)
		if (filterVeh) {
			const vm = r[21];
			const ok = ((vm & vehMask) !== 0) || (vehOther && ((vm & 128) !== 0 || vm === 0));
			if (!ok) return false;
		}

		// 3. Area filter (sql.js areaWhere + custom.js setCustomArea)
		if (ringBoxes) {
			if (!r[22]) return false;
			const lon = r[1], lat = r[0];
			let hit = false;
			for (const [w, s, e, n, ring] of ringBoxes) {
				if (lon >= w && lon <= e && lat >= s && lat <= n && inside([lon, lat], ring)) { hit = true; break; }
			}
			if (!hit) return false;
		} else if (id && geo !== 'citywide' && geo !== 'custom') {
			if (geo === 'borough') {
				const bi = r[13];
				if (bi < 0 || !data.boros[bi].toLowerCase().includes(boroLower)) return false;
			} else if (geo === 'intersection') {
				if (ixIdx < 0 || !r[20] || !r[20].includes(ixIdx)) return false;
			} else if (geo === 'community_board') {
				if (r[14] == null || r[14] !== numId) return false;
			} else if (geo === 'city_council') {
				if (r[15] == null || String(r[15]) !== id) return false;
			} else if (geo === 'neighborhood') {
				if (ntaIdx < 0 || r[16] !== ntaIdx) return false;
			} else if (geo === 'nypd_precinct') {
				if (r[17] == null || r[17] !== numId) return false;
			} else if (geo === 'assembly') {
				if (r[18] == null || String(r[18]) !== id) return false;
			} else if (geo === 'senate') {
				if (r[19] == null || r[19] !== numId) return false;
			}
		}
		return true;
	};
}

/**
 * Run mapSQL + statsSQL + factorsSQL in one linear pass over a compact monthly JSON payload.
 * Returns { rows, stats, factors } with identical shapes and values to db.js query(S.*SQL).
 */
export function queryFastMonth(data, p) {
	const match = makeMatcher(data, p);
	const streets = data.streets;
	const factorNames = data.factors;

	const stats = {
		total_crashes: 0,
		cyclist_injured: 0, cyclist_killed: 0,
		motorist_injured: 0, motorist_killed: 0,
		pedestrian_injured: 0, pedestrian_killed: 0,
		other_injured: 0, other_killed: 0,
		persons_injured: 0, persons_killed: 0
	};
	const factorCounts = new Int32Array(factorNames.length);
	/** @type {Map<string, any>} */
	const groups = new Map();

	for (const r of data.rows) {
		if (!match(r)) continue;
		const pi = r[4], pk = r[5], pedi = r[6], pedk = r[7], cyci = r[8], cyck = r[9], moti = r[10], motk = r[11];
		const oi = pi - (pedi + cyci + moti);
		const ok = pk - (pedk + cyck + motk);

		stats.total_crashes += 1;
		stats.cyclist_injured += cyci; stats.cyclist_killed += cyck;
		stats.motorist_injured += moti; stats.motorist_killed += motk;
		stats.pedestrian_injured += pedi; stats.pedestrian_killed += pedk;
		stats.other_injured += oi; stats.other_killed += ok;
		stats.persons_injured += pi; stats.persons_killed += pk;

		const cfs = r[12];
		for (let i = 0; i < cfs.length; i++) factorCounts[cfs[i]]++;

		if (r[22]) {
			const lat = r[0], lon = r[1], onIdx = r[2], crIdx = r[3];
			const key = `${lat}|${lon}|${onIdx}|${crIdx}`;
			let g = groups.get(key);
			if (!g) {
				g = {
					latitude: lat, longitude: lon,
					on_street_name: onIdx >= 0 ? streets[onIdx] : '',
					cross_street_name: crIdx >= 0 ? streets[crIdx] : '',
					total_crashes: 0,
					cyclist_injured: 0, cyclist_killed: 0,
					motorist_injured: 0, motorist_killed: 0,
					pedestrian_injured: 0, pedestrian_killed: 0,
					other_injured: 0, other_killed: 0,
					persons_injured: 0, persons_killed: 0
				};
				groups.set(key, g);
			}
			g.total_crashes += 1;
			g.cyclist_injured += cyci; g.cyclist_killed += cyck;
			g.motorist_injured += moti; g.motorist_killed += motk;
			g.pedestrian_injured += pedi; g.pedestrian_killed += pedk;
			g.other_injured += oi; g.other_killed += ok;
			g.persons_injured += pi; g.persons_killed += pk;
		}
	}

	const orderKey = (g) => (g.persons_killed > 0 ? 3 : g.persons_injured > 0 ? 2 : g.total_crashes > 11 ? 1 : 0);
	const rows = [...groups.values()].sort((a, b) => orderKey(a) - orderKey(b));

	const factors = [];
	for (let i = 0; i < factorCounts.length; i++) {
		if (factorCounts[i] > 0) factors.push({ count_factor: factorCounts[i], factor: factorNames[i] });
	}
	factors.sort((a, b) => b.count_factor - a.count_factor || a.factor.localeCompare(b.factor));

	return { rows, stats, factors };
}

/** Cache of fetched monthly JSON files so switching filters never re-fetches. */
const monthCache = new Map();

export function loadFastMonth(dataDir, ym) {
	const url = `${dataDir}months/${ym}.json`;
	if (!monthCache.has(url)) {
		monthCache.set(url, fetch(url).then((r) => {
			if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
			return r.json();
		}).catch((e) => { monthCache.delete(url); throw e; }));
	}
	return monthCache.get(url);
}
