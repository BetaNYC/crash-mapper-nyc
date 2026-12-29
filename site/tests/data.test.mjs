// The site's counting (src/lib/data/) and the small files it reads (pipeline/build_packs.py).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDir, crashPack } from './sample.mjs';
import { unpack } from '../src/lib/core/packed.js';
import { checkCore } from '../src/lib/core/check_core.mjs';
import { csvParts, mapAnswer, sourcesFor, totalsAnswer } from '../src/lib/data/crashes.js';
import { boardsFor, monthName, monthNumber, needsIndex, plan } from '../src/lib/data/plan.js';
import { areaMonths, blame, rankMonths } from '../src/lib/data/months.js';
import { askCsv, askMap, openParking } from '../src/lib/data/ask.js';
import { NewData, getOne, isHere, onNewData } from '../src/lib/data/store.js';
import { addressFile, addressName, findAddress, parse, searchAddresses, typedNumber } from '../src/lib/address.js';

const each = (v) => ({ cyclist: v, motorist: v, pedestrian: v });
const ALL = { injury: each(true), fatality: each(true), noInjuryFatality: false };
const VEH = { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true };
const only = (k) => Object.fromEntries(Object.keys(VEH).map((v) => [v, v === k]));
const NOV = { startDate: '2026-11', endDate: '2026-11', geo: 'citywide', identifier: '', filterType: ALL, filterVehicle: VEH, lngLats: [] };

test('the shared core is an unchanged copy', () => assert.deepEqual(checkCore(), []));

// ---- the counting rules, on a pack with every odd case (was tests/fastmap.test.mjs)
const TWO = ['MANHATTAN, BROADWAY & CHAMBERS ST|1', 'MANHATTAN, BROADWAY & WARREN ST|2'];
const corner = { lat: 40.713, lon: -74.006, on: 'BROADWAY', cross: 'CHAMBERS ST', boro: 'Manhattan', cb: '101', cc: '1' };
const SAMPLE = crashPack([
	{ ...corner, ix: TWO, harm: [2, 0, 1, 0, 0, 0, 0, 0], factors: ['Driver Inattention/Distraction', 'Unspecified'] }, // one pedestrian, one of no stated type
	{ ...corner, ix: TWO.slice(0, 1), harm: [0, 1, 0, 0, 0, 1, 0, 0], factors: ['Failure to Yield Right-of-Way'], veh: 8 | 2 },
	{ lat: 40.684, lon: -73.978, on: 'ATLANTIC AVE', boro: 'Brooklyn', cb: '306', cc: '39', factors: ['Unspecified'], veh: 0 }, // nobody hurt, no vehicle type
	{ harm: [1, 0, 0, 0, 0, 0, 1, 0], factors: ['Driver Inattention/Distraction'], veh: 16 } // no place: in the totals, never a dot
]);
const ask = (p, packs = [SAMPLE]) => mapAnswer(packs, { ...NOV, ...p });

test('counting: the whole city counts crashes with no place in the totals, and groups the others', () => {
	const { stats, rows, factors } = ask({});
	assert.deepEqual([stats.total_crashes, stats.persons_injured, stats.pedestrian_injured, stats.motorist_injured, stats.other_injured, stats.cyclist_killed, stats.persons_killed], [3, 3, 1, 1, 1, 1, 1]);
	assert.equal(rows.length, 1);
	assert.deepEqual([rows[0].total_crashes, rows[0].on_street_name, rows[0].cross_street_name, rows[0].latitude, rows[0].longitude], [2, 'BROADWAY', 'CHAMBERS ST', 40.713, -74.006]);
	assert.deepEqual(factors[0], { count_factor: 2, factor: 'Driver Inattention/Distraction' });
});

test('counting: "No Injury / Fatality", and crashes with no vehicle type count as Other', () => {
	const { stats, rows } = ask({ geo: 'community_board', identifier: '306', filterType: { injury: each(false), fatality: each(false), noInjuryFatality: true }, filterVehicle: only('other') });
	assert.equal(stats.total_crashes, 1);
	assert.equal(rows[0].on_street_name, 'ATLANTIC AVE');
	assert.equal(ask({ filterType: { injury: each(false), fatality: each(false), noInjuryFatality: true }, filterVehicle: only('car') }).stats.total_crashes, 0);
});

test('counting: a crash in two circles is in both; overlapping drawn areas count it once', () => {
	assert.equal(ask({ geo: 'intersection', identifier: TWO[1] }).stats.total_crashes, 1);
	assert.equal(ask({ geo: 'intersection', identifier: TWO[0] }).stats.total_crashes, 2);
	const ring = [[-74.01, 40.71], [-74.0, 40.71], [-74.0, 40.72], [-74.01, 40.72]];
	assert.equal(ask({ geo: 'custom', lngLats: [ring, ring] }).stats.total_crashes, 2);
	assert.equal(ask({ geo: 'custom', lngLats: [] }).stats.total_crashes, 3, 'no shape yet: the whole city');
});

test('counting: people of no stated type count only when a harm\'s three types are on and the other harm has one', () => {
	const pack = [crashPack([{ harm: [1, 0, 0, 0, 0, 0, 0, 0] }])];
	const n = (injury, fatality) => ask({ filterType: { injury, fatality, noInjuryFatality: false } }, pack).stats.total_crashes;
	assert.equal(n(each(true), each(true)), 1);
	assert.equal(n(each(true), { ...each(false), cyclist: true }), 1);
	assert.equal(n(each(true), each(false)), 0);
	assert.equal(n({ ...each(true), motorist: false }, each(true)), 0);
});

test('counting: months outside the range stay out, and the same place in two files is one dot', () => {
	const a = crashPack([{ ...corner, harm: [1, 0, 1, 0, 0, 0, 0, 0], month: '2025-12' }, { ...corner, harm: [1, 0, 1, 0, 0, 0, 0, 0], month: '2026-01' }]);
	const b = crashPack([{ ...corner, harm: [1, 0, 0, 0, 1, 0, 0, 0], month: '2026-02' }]);
	const r = ask({ startDate: '2026-01', endDate: '2026-02' }, [a, b]);
	assert.deepEqual([r.stats.total_crashes, r.rows.length, r.rows[0].total_crashes], [2, 1, 2]);
});

test('CSV: the original\'s columns, oldest first, quoted when needed; nothing to save gives no file', () => {
	const pack = crashPack([{ ...corner, harm: [1, 0, 1, 0, 0, 0, 0, 0], factors: ['Unspecified', 'Glare'] }, { harm: [0, 1, 0, 0, 0, 0, 0, 1], on: 'A "B" ST' }]);
	const extra = { columns: { id: [9, 4], minute: [1441, 59], zip: [0, 1], veh: [0, 1], hash: new Uint8Array(32).fill(171) }, meta: { zips: ['10007', ''], vehs: ['Sedan,Bike', 'Taxi'], socrata: null } };
	const lines = csvParts([pack], [extra], NOV).join('').split('\n');
	assert.equal(lines[0], 'cartodb_id,socrata_id,on_street_name,cross_street_name,date_time,latitude,longitude,borough,zip_code,crash_count,number_of_cyclist_injured,number_of_cyclist_killed,number_of_motorist_injured,number_of_motorist_killed,number_of_pedestrian_injured,number_of_pedestrian_killed,number_of_persons_injured,number_of_persons_killed,contributing_factors,vehicle_types');
	assert.equal(lines[1], `4,${'ab'.repeat(16)},"A ""B"" ST",,2026-11-01T00:59:00Z,,,,,1,0,0,0,1,0,0,0,1,,Taxi`);
	assert.equal(lines[2], `9,${'ab'.repeat(16)},BROADWAY,CHAMBERS ST,2026-11-02T00:01:00Z,40.713,-74.006,Manhattan,10007,1,0,0,0,0,1,0,1,0,"Unspecified,Glare","Sedan,Bike"`);
	assert.deepEqual(csvParts([pack], [extra], { ...NOV, geo: 'community_board', identifier: '306' }), []);
	assert.match(csvParts([pack], [{ ...extra, meta: { ...extra.meta, socrata: ['4400001', '4400002'] } }], NOV).join(''), /\n4,4400002,/); // ids that are plain numbers
});

test('blame: shared over the motor vehicles; over the bikes only alone; "other" when nothing is given', () => {
	assert.deepEqual(blame(1), [840, 0, 0, 0, 0, 0, 0, 0]);
	assert.deepEqual(blame(1 | 2 | 8), [420, 420, 0, 0, 0, 0, 0, 0]); // car, truck and bicycle
	assert.deepEqual(blame(8 | 64), [0, 0, 0, 420, 0, 0, 420, 0]);
	assert.deepEqual(blame(0), [0, 0, 0, 0, 0, 0, 0, 840]);
});

// ---- which files
const INDEX = { size: { hurt: { m: Object.fromEntries(Array.from({ length: 24 }, (_, i) => [monthName(monthNumber('2025-01') + i), 100])), y: { 2025: 700, 2026: 700 }, b: { 101: 90, 306: 500 } },
	hurtx: { m: { '2025-01': 1 }, b: { 101: 1 } }, none: { m: {}, y: {}, b: {} } }, boards: { 101: [-74.02, 40.7, -74, 40.72], 306: [-74.01, 40.66, -73.97, 40.69] },
areas: { borough: { Manhattan: [255, '101'], Brooklyn: [255, '306'] }, city_council: { 1: [255, '101'] } } };
const paths = (p, o) => plan(INDEX, { ...NOV, ...p }, 'hurt', o).map((f) => f.path);

test('plan: months, whole years or boards, whichever is fewest new bytes; never a crash twice', () => {
	assert.deepEqual(paths({ startDate: '2025-11', endDate: '2026-01' }), ['hurt/m/2025-11', 'hurt/m/2025-12', 'hurt/m/2026-01']);
	assert.deepEqual(paths({ startDate: '2025-01', endDate: '2026-02' }), ['hurt/y/2025', 'hurt/m/2026-01', 'hurt/m/2026-02']);
	assert.deepEqual(paths({ startDate: '2025-01', endDate: '2026-12', geo: 'city_council', identifier: '1' }), ['hurt/b/101']);
	assert.deepEqual(paths({ startDate: '2025-01', endDate: '2025-02', geo: 'borough', identifier: 'brook' }), ['hurt/m/2025-01', 'hurt/m/2025-02']);
	assert.deepEqual(paths({ startDate: '2025-01', endDate: '2025-02', geo: 'borough', identifier: 'brook' }, { here: (f) => f === 'hurt/b/306' }), ['hurt/b/306'], 'what is here costs nothing');
	assert.deepEqual(paths({ startDate: '2025-01', endDate: '2025-12' }, { with: 'hurtx' }).length, 12, 'a CSV never reads years: their extra columns are not made');
	assert.deepEqual(plan(null, NOV, 'hurt').map((f) => f.path), ['hurt/m/2026-11'], 'one month needs no list of files');
	assert.deepEqual(paths({ geo: 'city_council', identifier: 'nowhere' }), [], 'an area that does not exist');
	assert.deepEqual([needsIndex(NOV), needsIndex({ startDate: '2026-09', endDate: '2026-11' }), needsIndex({ startDate: '2026-08', endDate: '2026-11' })], [false, false, true]);
});

test('plan: a drawn shape takes every board whose box it touches', () => {
	const ring = [[-74.005, 40.68], [-74.004, 40.68], [-74.004, 40.71]];
	assert.deepEqual(boardsFor(INDEX, { geo: 'custom', lngLats: [ring] }), ['101', '306']);
	assert.deepEqual(boardsFor(INDEX, { geo: 'custom', lngLats: [ring.map(([x, y]) => [x, y - 0.025])] }), ['306']);
});

test('sources: a crash type reads the crashes that hurt someone; the others only when asked for', () => {
	assert.deepEqual(sourcesFor(ALL), ['hurt']);
	assert.deepEqual(sourcesFor({ injury: each(false), fatality: each(false), noInjuryFatality: true }), ['none']);
	assert.deepEqual(sourcesFor({ injury: each(false), fatality: each(false), noInjuryFatality: false }), ['hurt', 'none']);
});

test('address: the number is known before the street is typed', () => {
	assert.equal(typedNumber('250'), '');
	assert.equal(typedNumber('250 b'), '250');
	assert.equal(typedNumber(' 37-12a 35'), '37-12A');
	assert.equal(typedNumber('Broadway'), '');
});

// ---- the real builder on the fixture crashes, then every question both ways
let dir = '';
const read = (path) => unpack(new Uint8Array(readFileSync(join(buildDir(dir), `${path}.bin`))));
const json = (path) => JSON.parse(readFileSync(join(buildDir(dir), path), 'utf8'));
before(() => {
	dir = mkdtempSync(join(tmpdir(), 'packs-'));
	execFileSync('uv', ['run', '-q', 'tests/old/fixture.py', dir]);
	execFileSync('uv', ['run', '-q', '../pipeline/build_packs.py', dir]);
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('build_packs: Council 22 from the files matches the live site of 2026-11-19, by year and by board', () => {
	const p = { ...NOV, startDate: '2025-11', endDate: '2026-10', geo: 'city_council', identifier: '22' }, index = json('index.json');
	const want = { total_crashes: 572, cyclist_injured: 90, pedestrian_injured: 137, motorist_injured: 392, other_injured: 76, persons_injured: 695,
		cyclist_killed: 0, pedestrian_killed: 3, motorist_killed: 2, other_killed: 1, persons_killed: 6 };
	for (const files of [['hurt/y/2025', 'hurt/y/2026'], boardsFor(index, p).map((b) => `hurt/b/${b}`)]) assert.deepEqual(mapAnswer(files.map(read), p).stats, want);
	assert.equal(areaMonths(boardsFor(index, p).map((b) => read(`hurt/b/${b}`)), p, VEH).length, 14);
	const city = totalsAnswer(json('totals/citywide.json'), { ...p, geo: 'citywide' });
	assert.deepEqual(city, (({ stats, factors }) => ({ stats, factors }))(mapAnswer([read('hurt/y/2025'), read('hurt/y/2026')], { ...p, geo: 'citywide' })));
	assert.ok(rankMonths(json('rank/city_council.json'), VEH).find((a) => a.id === '22').rows.length > 10);
});

test('a page left open over a new night never mixes the two: it says so instead', async () => {
	const next = `${dir}-next`, p = { ...NOV, startDate: '2026-09', endDate: '2026-10' };
	cpSync(dir, next, { recursive: true });
	// the new night has one more crash, first in its month, so every row of the old files is one off
	execFileSync('uv', ['run', '-q', '--with', 'duckdb', 'python', '-c', `import duckdb, glob
con = duckdb.connect(); f = glob.glob('${next}/crashes/2026.parquet')[0]
con.execute(f"CREATE TABLE c AS SELECT * FROM read_parquet('{f}')")
con.execute("INSERT INTO c SELECT * REPLACE (0 AS cartodb_id, 'ffffffffffffffffffffffffffffffff' AS socrata_id) FROM c WHERE month = 9 LIMIT 1")
con.execute(f"COPY c TO '{f}'")`]);
	execFileSync('uv', ['run', '-q', '../pipeline/build_packs.py', next]);
	let night = dir, told = 0, what = '';
	const asked = [], real = globalThis.fetch;
	globalThis.fetch = async (u, init) => {
		asked.push(u);
		if (u.endsWith('meta.json')) assert.equal(init.cache, 'no-cache', 'never an old copy the browser kept');
		const f = night + decodeURIComponent(u.slice('/data'.length));
		return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
	};
	onNewData((w) => { told++; what = w; });
	try {
		const first = await askMap(p), csv = (await askCsv({ ...p, startDate: '2026-10' })).join('').split('\n').length - 1;
		assert.ok(first.stats.total_crashes > csv && csv > 0);
		assert.equal(asked[0], '/data/meta.json');
		night = next;
		await assert.rejects(askCsv(p), NewData);
		assert.deepEqual([told, what], [1, 'data'], 'the page is told once');
		await assert.rejects(askMap({ ...p, startDate: '2025-10' }), NewData);
		await assert.rejects(openParking(p, []), NewData);
		await assert.rejects(getOne('boundaries/borough.geojson'), NewData);
		assert.equal((await askMap(p)).stats.total_crashes, first.stats.total_crashes, 'what is here still counts');
		night = dir; // the same night: a file that is really missing is only that
		await assert.rejects(getOne('nothing.json'), (e) => !(e instanceof NewData));
		assert.ok(!isHere('nothing.json'));
		assert.equal(what, 'data');
		// an older version of the site was put back: it has a meta.json that names no build, and no packs
		night = `${dir}-next/older`;
		cpSync(`${dir}/parking`, `${night}/parking`, { recursive: true });
		writeFileSync(`${night}/meta.json`, JSON.stringify({ max_month: '2026-11' }));
		await assert.rejects(askMap({ ...p, startDate: '2025-10' }), NewData);
		assert.equal(what, 'page');
		globalThis.fetch = async () => { throw new TypeError('no line'); };
		await assert.rejects(askMap({ ...p, startDate: '2025-10' }), (e) => !(e instanceof NewData), 'no line is only that');
	} finally { globalThis.fetch = real; rmSync(next, { recursive: true, force: true }); }
});

test('build_packs: an address is in the file its number names', () => {
	const file = read(addressFile('250'));
	assert.deepEqual(searchAddresses(file, parse('250 broadw')).map((r) => [r.label, r.boro]), [['250 BROADWAY', '1'], ['250 BROADWAY', '3']]);
	assert.deepEqual(searchAddresses(file, parse('250 Broadway, Brooklyn')).map((r) => [r.boro, r.zip, r.community_board, r.city_council, r.lon, r.lat]), [['3', '11211', 301, 34, -73.96, 40.7]]);
	assert.equal(searchAddresses(file, parse('250 1st Ave'))[0].label, '250 1 AVENUE');
	assert.deepEqual(searchAddresses(file, parse('251 Broadway')), []);
	assert.equal(searchAddresses(read(addressFile('37-12')), parse('37-12 35th Avenue'))[0].label, '37-12 35 AVENUE');
});

test('an address in a link (#159): the one the City has, by its whole street and borough, or none', () => {
	const find = (text) => { const p = parse(text); return p ? findAddress(read(addressFile(p.num === '251' ? '250' : p.num)), p) : undefined; }; // the made-up data has no file for 251
	for (const r of [...searchAddresses(read(addressFile('250')), parse('250 broadw')), searchAddresses(read(addressFile('250')), parse('250 1st Ave'))[0], searchAddresses(read(addressFile('37-12')), parse('37-12 35th Avenue'))[0]])
		assert.deepEqual(find(addressName(r)), r);
	for (const no of ['', 'Home', '250 BROADW, Manhattan', '250 BROADWAY', '250 BROADWAY, Queens', '250 BROADWAY, Nowhere', '251 BROADWAY, Manhattan', '<b>250</b> BROADWAY, Manhattan']) assert.equal(find(no), undefined, no);
});

test('no license plate in the packs (pipeline/check_no_plates.py reads them too)', () => {
	const r = spawnSync('uv', ['run', '-q', '../pipeline/check_no_plates.py', dir], { encoding: 'utf8' });
	assert.equal(r.status, 0, r.stdout + r.stderr);
	assert.ok(readdirSync(buildDir(dir)).includes('summons'));
});

test('the same numbers as the old SQL: 300 random questions on the fixture', () => {
	const r = spawnSync(process.execPath, ['tests/same_numbers.mjs', '300', '5', dir], { encoding: 'utf8' });
	assert.equal(r.status, 0, r.stdout + r.stderr);
	assert.match(r.stdout, / 0 answers differ/);
});

test('the same numbers as the old SQL, on the real data', { skip: !existsSync('static/data/packs') || !existsSync('static/data/chart.parquet') }, () => {
	const r = spawnSync(process.execPath, ['tests/same_numbers.mjs', '200', '11'], { encoding: 'utf8' });
	assert.equal(r.status, 0, r.stdout + r.stderr);
});
