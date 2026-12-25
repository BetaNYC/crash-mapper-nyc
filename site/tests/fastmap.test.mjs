// Exact parity tests for fastmap.js against sql.js semantics (and real monthly data when present).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { queryFastMonth } from '../src/lib/fastmap.js';

const ALL_TYPES = {
	injury: { cyclist: true, motorist: true, pedestrian: true },
	fatality: { cyclist: true, motorist: true, pedestrian: true },
	noInjuryFatality: false
};
const ALL_VEH = { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true };

// Synthetic dataset exercising every edge case: unlocated crashes, unknown injuries/deaths,
// no-injury crashes, unspecified vehicles (vmask=0), multi-circle intersections, drawn polygons.
const SAMPLE = {
	month: '2026-11',
	streets: ['BROADWAY', 'CHAMBERS ST', 'ATLANTIC AVE'],
	factors: ['Driver Inattention/Distraction', 'Failure to Yield Right-of-Way', 'Unspecified'],
	boros: ['Manhattan', 'Brooklyn'],
	ntas: ['Battery Park City-Lower Manhattan', 'Park Slope'],
	ixs: ['MANHATTAN, BROADWAY & CHAMBERS ST|1', 'MANHATTAN, BROADWAY & WARREN ST|2'],
	rows: [
		// 0: Manhattan CB 101, 2 persons injured (1 ped + 1 unknown), car, 2 overlapping intersections
		[40.713, -74.006, 0, 1, 2, 0, 1, 0, 0, 0, 0, 0, [0, 2], 0, 101, '1', 0, 1, '65', 27, [0, 1], 1, 1],
		// 1: Same spot, 1 cyclist killed, bicycle + truck
		[40.713, -74.006, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, [1], 0, 101, '1', 0, 1, '65', 27, [0], 8 | 2, 1],
		// 2: Brooklyn CB 306, no injury/fatality, unspecified vehicle (vmask=0)
		[40.684, -73.978, 2, -1, 0, 0, 0, 0, 0, 0, 0, 0, [2], 1, 306, '39', 1, 78, '52', 26, null, 0, 1],
		// 3: Unlocated crash (has_geom=0), 1 motorist injured, SUV -> counts in stats/factors, NOT map dots
		[null, null, -1, -1, 1, 0, 0, 0, 0, 0, 1, 0, [0], -1, null, null, -1, null, null, null, null, 16, 0]
	]
};

test('fastmap: default citywide counts unlocated crashes in stats and groups located dots', () => {
	const res = queryFastMonth(SAMPLE, {
		startDate: '2026-11', endDate: '2026-11', geo: 'citywide', identifier: '',
		filterType: ALL_TYPES, filterVehicle: ALL_VEH, lngLats: []
	});
	assert.equal(res.stats.total_crashes, 3);
	assert.equal(res.stats.persons_injured, 3);
	assert.equal(res.stats.pedestrian_injured, 1);
	assert.equal(res.stats.motorist_injured, 1);
	assert.equal(res.stats.other_injured, 1);
	assert.equal(res.stats.cyclist_killed, 1);
	assert.equal(res.stats.persons_killed, 1);
	assert.equal(res.rows.length, 1); // rows 0 and 1 share lat/lon/streets; row 3 has_geom=0
	assert.equal(res.rows[0].total_crashes, 2);
	assert.equal(res.rows[0].on_street_name, 'BROADWAY');
	assert.equal(res.rows[0].cross_street_name, 'CHAMBERS ST');
	assert.deepEqual(res.factors[0], { count_factor: 2, factor: 'Driver Inattention/Distraction' });
});

test('fastmap: noInjuryFatality and unspecified vehicle (vmask=0) match sql.js', () => {
	const noInj = { injury: { cyclist: false, motorist: false, pedestrian: false }, fatality: { cyclist: false, motorist: false, pedestrian: false }, noInjuryFatality: true };
	const onlyOther = { ...Object.fromEntries(Object.keys(ALL_VEH).map((k) => [k, false])), other: true };
	const res = queryFastMonth(SAMPLE, {
		startDate: '2026-11', endDate: '2026-11', geo: 'community_board', identifier: '306',
		filterType: noInj, filterVehicle: onlyOther, lngLats: []
	});
	assert.equal(res.stats.total_crashes, 1);
	assert.equal(res.rows.length, 1);
	assert.equal(res.rows[0].on_street_name, 'ATLANTIC AVE');
});

test('fastmap: multi-circle intersection and custom polygon count a crash once', () => {
	const ixRes = queryFastMonth(SAMPLE, {
		startDate: '2026-11', endDate: '2026-11', geo: 'intersection', identifier: 'MANHATTAN, BROADWAY & WARREN ST|2',
		filterType: ALL_TYPES, filterVehicle: ALL_VEH, lngLats: []
	});
	assert.equal(ixRes.stats.total_crashes, 1);

	const ring = [[-74.01, 40.71], [-74.00, 40.71], [-74.00, 40.72], [-74.01, 40.72]];
	const customRes = queryFastMonth(SAMPLE, {
		startDate: '2026-11', endDate: '2026-11', geo: 'custom', identifier: '',
		filterType: ALL_TYPES, filterVehicle: ALL_VEH, lngLats: [ring, ring]
	});
	assert.equal(customRes.stats.total_crashes, 2); // overlapping rings count each crash once
});

test('fastmap: exact parity against DuckDB sql.js on real monthly data', { skip: !existsSync('static/data/months/2026-11.json') || !existsSync('static/data/crashes/2026.parquet') }, () => {
	const data = JSON.parse(readFileSync('static/data/months/2026-11.json', 'utf8'));
	const cases = [
		{ name: 'citywide default', p: { startDate: '2026-11', endDate: '2026-11', geo: 'citywide', identifier: '', filterType: ALL_TYPES, filterVehicle: ALL_VEH, lngLats: [] } },
		{ name: 'CB 306', p: { startDate: '2026-11', endDate: '2026-11', geo: 'community_board', identifier: '306', filterType: ALL_TYPES, filterVehicle: ALL_VEH, lngLats: [] } },
		{ name: 'CC 22 ped+cyc inj', p: { startDate: '2026-11', endDate: '2026-11', geo: 'city_council', identifier: '22',
			filterType: { injury: { cyclist: true, motorist: false, pedestrian: true }, fatality: { cyclist: false, motorist: false, pedestrian: false }, noInjuryFatality: false },
			filterVehicle: ALL_VEH, lngLats: [] } },
		{ name: 'noInjuryFatality + other vehicle', p: { startDate: '2026-11', endDate: '2026-11', geo: 'borough', identifier: 'Brooklyn',
			filterType: { injury: { cyclist: false, motorist: false, pedestrian: false }, fatality: { cyclist: false, motorist: false, pedestrian: false }, noInjuryFatality: true },
			filterVehicle: { ...Object.fromEntries(Object.keys(ALL_VEH).map((k) => [k, false])), other: true }, lngLats: [] } },
		...[['injury', 'fatality'], ['fatality', 'injury']].map(([yes, no]) => ({ name: `every ${yes}, no ${no}`, p: { startDate: '2026-11', endDate: '2026-11', geo: 'citywide', identifier: '',
			filterType: { [yes]: { cyclist: true, motorist: true, pedestrian: true }, [no]: { cyclist: false, motorist: false, pedestrian: false }, noInjuryFatality: false }, filterVehicle: ALL_VEH, lngLats: [] } })),
		{ name: 'motorist injury off', p: { startDate: '2026-11', endDate: '2026-11', geo: 'citywide', identifier: '',
			filterType: { injury: { cyclist: true, motorist: false, pedestrian: true }, fatality: { cyclist: true, motorist: true, pedestrian: true }, noInjuryFatality: false },
			filterVehicle: ALL_VEH, lngLats: [] } }
	];
	const py = `
import duckdb, json, subprocess, sys
con = duckdb.connect()
con.execute("CREATE VIEW crashes_all_prod_v2 AS SELECT * FROM read_parquet('static/data/crashes/2026.parquet')")
cases = json.loads(sys.argv[1])
out = []
for c in cases:
    p = json.dumps(c['p'])
    sqls = json.loads(subprocess.check_output(['node', '--input-type=module', '-e',
        f"import * as S from './src/lib/sql.js'; const p={p}; console.log(JSON.stringify([S.statsSQL(p), S.mapSQL(p), S.factorsSQL(p)]))"], text=True))
    st_row = con.execute(sqls[0]).fetchone()
    st_cols = [d[0] for d in con.description]
    st = {k: (0 if v is None else int(v)) for k, v in zip(st_cols, st_row)}
    dots = con.execute(sqls[1]).fetchall()
    fx = [{'count_factor': int(r[0]), 'factor': r[1]} for r in con.execute(sqls[2]).fetchall()]
    out.append({'name': c['name'], 'stats': st, 'dot_count': len(dots), 'dot_crashes': sum(int(d[4]) for d in dots), 'factors': {r[1]: int(r[0]) for r in con.execute(sqls[2]).fetchall()}})
print(json.dumps(out))
`;
	const expected = JSON.parse(execFileSync('uv', ['run', '--with', 'duckdb', 'python', '-c', py, JSON.stringify(cases)], { encoding: 'utf8' }));
	for (let i = 0; i < cases.length; i++) {
		const got = queryFastMonth(data, cases[i].p);
		const want = expected[i];
		assert.deepEqual(got.stats, want.stats, `${want.name}: stats mismatch`);
		assert.equal(got.rows.length, want.dot_count, `${want.name}: dot_count mismatch`);
		assert.equal(got.rows.reduce((a, r) => a + r.total_crashes, 0), want.dot_crashes, `${want.name}: dot_crashes mismatch`);
		assert.deepEqual(Object.fromEntries(got.factors.map((x) => [x.factor, x.count_factor])), want.factors, `${want.name}: factors mismatch`);
	}
});
