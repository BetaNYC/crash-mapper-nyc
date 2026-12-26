// The same numbers: thousands of random questions, answered by the site's counting (src/lib/data/) and by
// its old SQL in DuckDB (tests/old/). Every count must match.
//
//   node tests/same_numbers.mjs [questions=2400] [seed=1] [data folder=static/data]
//
// A quarter each: any dates in the whole city, one area, a drawn shape or two, and the map layers and
// chart pages. An area's question is asked of both ways to answer it: by date and by community board.
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from './old/sql.js';
import * as L from './old/layers-sql.js';
import * as C from './old/chart-sql.js';
import { unpack } from '../src/lib/core/packed.js';
import { hasArea, plan, boardsFor, monthName, monthNumber } from '../src/lib/data/plan.js';
import { mapAnswer, sourcesFor, totalsAnswer } from '../src/lib/data/crashes.js';
import { injuryAnswer, layerAnswer } from '../src/lib/data/points.js';
import { areaMonths, rankMonths, seenTest, totalsMonths } from '../src/lib/data/months.js';
import { addressFile, parse, searchAddresses } from '../src/lib/address.js';
import { areaKey } from '../src/lib/chart/names.js';
import { parkingWords } from '../src/lib/parking.js';
import { summonsWords } from '../src/lib/summons.js';
import { buildDir } from './sample.mjs';
import { STACK_CAP, cellSize } from '../src/lib/parking.js';

const VEH = ['car', 'truck', 'motorcycle', 'bicycle', 'suv', 'busvan', 'scooter', 'other'];
const me = fileURLToPath(import.meta.url);

/** The packs, from disk. */
export function reader(data) {
	const kept = new Map(), at = buildDir(data);
	const read = (path) => {
		if (!kept.has(path)) kept.set(path, path.endsWith('.json') ? JSON.parse(readFileSync(join(at, path), 'utf8')) : unpack(new Uint8Array(readFileSync(join(at, `${path}.bin`)))));
		return kept.get(path);
	};
	return read;
}

function questions(count, seed, data) {
	let s = seed >>> 0;
	const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
	const int = (n) => Math.floor(rnd() * n), pick = (a) => a[int(a.length)];
	const index = JSON.parse(readFileSync(join(buildDir(data), 'index.json'), 'utf8')), meta = JSON.parse(readFileSync(join(data, 'meta.json'), 'utf8'));
	const first = monthNumber(meta.min_month), last = monthNumber(meta.max_month);
	const layers = Object.keys(index.size).filter((k) => k === 'parking' || k === 'summons');
	const dates = () => {
		const long = pick([0, 0, 1, 2, 5, 11, 23, 59, last - first]), a = first + int(last - first + 1);
		return { startDate: monthName(a), endDate: monthName(Math.min(last, a + int(long + 1))) };
	};
	const types = () => {
		const r = rnd(), some = () => ({ cyclist: rnd() < 0.5, motorist: rnd() < 0.5, pedestrian: rnd() < 0.5 }), all = (v) => ({ cyclist: v, motorist: v, pedestrian: v });
		if (r < 0.35) return { injury: all(true), fatality: all(true), noInjuryFatality: false };
		if (r < 0.42) return { injury: all(false), fatality: all(false), noInjuryFatality: rnd() < 0.5 };
		if (r < 0.52) return { injury: all(rnd() < 0.5), fatality: some(), noInjuryFatality: false };
		if (r < 0.62) return { injury: some(), fatality: all(rnd() < 0.5), noInjuryFatality: false };
		return { injury: some(), fatality: some(), noInjuryFatality: false };
	};
	const vehicles = () => { const r = rnd(); return Object.fromEntries(VEH.map((v) => [v, r < 0.4 ? true : r < 0.6 ? false : rnd() < 0.4])); };
	const ring = () => { // 3 to 7 corners around a point somewhere in the city, from a block to a borough wide
		const [x, y, r] = [-74.05 + rnd() * 0.3, 40.55 + rnd() * 0.33, pick([0.004, 0.01, 0.03, 0.08])], n = 3 + int(5), turn = rnd() * 6;
		return Array.from({ length: n }, (_, i) => [+(x + r * (0.4 + rnd()) * Math.cos(turn + (6.283 * i) / n)).toFixed(6), +(y + r * (0.4 + rnd()) * Math.sin(turn + (6.283 * i) / n)).toFixed(6)]);
	};
	const area = (kind) => {
		if (kind === 'citywide') return { geo: 'citywide', identifier: '', lngLats: [] };
		if (kind === 'custom') return { geo: 'custom', identifier: '', lngLats: rnd() < 0.6 ? [ring()] : [ring(), ring()] };
		const geo = pick(Object.keys(index.areas));
		return { geo, identifier: rnd() < 0.02 ? 'nowhere' : pick(Object.keys(index.areas[geo])), lngLats: [] };
	};
	return Array.from({ length: count }, (_, i) => {
		const what = i % 4 < 3 ? 'map' : pick(['injuries', 'chart', 'chart', 'chartcustom', 'rank', 'citymonths', ...layers, ...layers]);
		const p = { ...dates(), ...area(what === 'chartcustom' ? 'custom' : i % 4 < 3 ? ['citywide', 'area', 'custom'][i % 4] : pick(['citywide', 'area', 'custom'])), filterType: types(), filterVehicle: vehicles() };
		const zoom = pick([10, 11, 12, 13, 14, 15]), x = -74.0 + rnd() * 0.2, y = 40.6 + rnd() * 0.25;
		return { what, p, zoom, box: [[x, y], [x + 40 / 2 ** zoom, y + 25 / 2 ** zoom]], chartGeo: pick(Object.keys(index.areas)), off: rnd() < 0.5, pick: rnd() };
	});
}

const DOTS = 'round(latitude * 1e7)::BIGINT, round(longitude * 1e7)::BIGINT, on_street_name, cross_street_name';
const COUNTS = ['total_crashes', 'cyclist_injured', 'cyclist_killed', 'motorist_injured', 'motorist_killed', 'pedestrian_injured', 'pedestrian_killed', 'other_injured', 'other_killed', 'persons_injured', 'persons_killed'];
const PEOPLE = ['cyclist', 'motorist', 'pedestrian', 'unknown'].flatMap((t) => [`${t}_injured`, `${t}_killed`]);
const SHARES = C.SHARES;

/** What the old SQL is asked. */
function old(q, read) {
	const { what, p, box, zoom } = q, rings = p.geo === 'custom' ? p.lngLats : null;
	if (what === 'map') return { what, rings, sql: { stats: S.statsSQL(p), factors: S.factorsSQL(p), '#dots': `SELECT ${DOTS}, ${COUNTS.map((c) => `${c}::BIGINT`).join(', ')} FROM (${S.mapSQL(p)})` } };
	if (what === 'rank' || what === 'chart') return { what, sql: { '#months': `SELECT ${q.chartGeo}, year_month, ${[...PEOPLE, 'persons_injured', 'persons_killed'].map((c) => `${c}::BIGINT`).join(', ')}, ${SHARES.map((c) => `round(${c} * 840)::BIGINT`).join(', ')} FROM (${C.byGeoSQL(q.chartGeo, p.filterVehicle)}) ${what === 'chart' ? `WHERE ${q.chartGeo} = '${chartArea(q, read).replace(/'/g, "''")}'` : `QUALIFY year_month >= strftime(strptime(max(year_month) OVER () || '-01', '%Y-%m-%d') - INTERVAL 24 MONTH, '%Y-%m')`}`, names: `SELECT DISTINCT ${q.chartGeo} AS name FROM (${C.byGeoSQL(q.chartGeo, p.filterVehicle)})` } };
	if (what === 'citymonths') return { what, sql: { '#months': `SELECT 'x', year_month, ${[...PEOPLE, 'persons_injured', 'persons_killed'].map((c) => `${c}::BIGINT`).join(', ')}, ${SHARES.map((c) => `round(${c} * 840)::BIGINT`).join(', ')} FROM (${C.citywideSQL(p.filterVehicle)})` } };
	if (what === 'chartcustom') return { what, rings: rings.slice(0, 1), sql: { '#months': `SELECT 'x', year_month, ${[...PEOPLE, 'persons_injured', 'persons_killed'].map((c) => `${c}::BIGINT`).join(', ')} FROM (${C.customSQL(p.filterVehicle, 0)})` } };
	const table = what, size = cellSize(zoom), offs = offOf(q);
	const where = what === 'injuries' ? L.injuriesWhere(p) : what === 'parking' ? L.parkingWhere(p, offs) : L.summonsWhere(p, offs);
	const words = { parking: L.parkingPointsSQL, summons: L.summonsPointsSQL, injuries: L.injuryPointsSQL }[what](where, box);
	const cols = { parking: 'n, first, last, types', summons: 'n, first, last, cats, codes', injuries: `n, crashes, first, last, ${L.GROUPS.join(', ')}` }[what];
	return { what, rings, view: what === 'injuries' ? L.viewSQL(p.filterType) : '', sql: {
		total: L.totalSQL(where, table), gridMax: L.gridMaxSQL(where, size, table), chips: L.chipCountSQL(where, box, STACK_CAP, table),
		'#grid': `SELECT n, round(lon * 1e9)::BIGINT, round(lat * 1e9)::BIGINT FROM (${L.gridSQL(where, size, box, table)})`,
		'#points': `SELECT round(lat * 1e5)::BIGINT, round(lon * 1e5)::BIGINT, ${cols} FROM (${words})` } };
}
const OFF = { parking: ['Blocked Hydrant', 'Blocked Sidewalk'], summons: ['CAR/SUV', 'BIKE'] };
const offOf = (q) => (q.off ? OFF[q.what] ?? [] : []);
const chartArea = (q, read) => { const ids = Object.keys(read('index.json').areas[q.chartGeo]); return areaKey(q.chartGeo, ids[Math.floor(q.pick * ids.length)]); };

const text = (v) => (v == null ? '' : String(v));
const sum = (rows) => { const lines = rows.map((r) => r.map(text).join('|')).sort(bytes); return [lines.length, createHash('md5').update(lines.join('\n')).digest('hex'), lines]; };
/** Python sorts by code point; every name here is plain text, so < does the same. */
const bytes = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const i1 = (n, k) => Math.sign(n) * Math.round(Math.abs(n * k)); // halves away from 0, as DuckDB rounds

/** What the site says, once for each way to answer. */
function now(q, read) {
	const { what, p, box, zoom } = q, index = read('index.json');
	const ways = (source, withX) => {
		const time = plan(index, { ...p, geo: 'citywide' }, source), list = [plan(index, p, source, withX ? { with: withX } : {}), time];
		if (hasArea(p)) list.push(boardsFor(index, p).filter((b) => index.size[source]?.b?.[b]).map((b) => ({ path: `${source}/b/${b}` })));
		return list;
	};
	const months = (rows, name = 'x', shares = true) => rows.map((r) => [name, r.year_month, ...PEOPLE.map((k) => r[k]), r.persons_injured, r.persons_killed, ...(shares ? SHARES.map((k) => i1(r[k], 840)) : [])]);
	if (what === 'map') {
		const sources = sourcesFor(p.filterType), each = sources.map((s) => ways(s));
		const out = each[0].map((_, w) => {
			const a = mapAnswer(each.flatMap((list) => list[w].map((f) => read(f.path))), p);
			return { stats: [a.stats], factors: a.factors, '#dots': sum(a.rows.map((r) => [i1(r.latitude, 1e7), i1(r.longitude, 1e7), r.on_street_name, r.cross_street_name, ...COUNTS.map((c) => r[c])])) };
		});
		if (p.geo === 'citywide' || (p.geo === 'borough' && existsSync(join(buildDir(DATA), 'totals', `${p.identifier}.json`)))) {
			const a = totalsAnswer(read(`totals/${p.geo === 'citywide' ? 'citywide' : p.identifier}.json`), p);
			out.push({ stats: [a.stats], factors: a.factors });
		}
		return out;
	}
	const veh = p.filterVehicle, ids = Object.entries(index.areas[q.chartGeo]);
	const names = ids.filter(([, [bits]]) => seenTest(veh)(bits)).map(([id]) => ({ name: areaKey(q.chartGeo, id) }));
	if (what === 'citymonths') return [{ '#months': sum(months(totalsMonths(read('totals/citywide.json'), veh))) }];
	if (what === 'rank') return [{ names, '#months': sum(rankMonths(read(`rank/${q.chartGeo}.json`), veh).flatMap(({ id, rows }) => months(rows, areaKey(q.chartGeo, id)))) }];
	const everything = { startDate: monthName(0), endDate: monthName(99999) };
	const full = (a) => boardsFor(index, a).filter((b) => index.size.hurt.b[b]).map((b) => read(`hurt/b/${b}`));
	// a month whose crashes hurt nobody has a row of zeros in the old answer and none in the new; the pages show 0 for both
	if (what === 'chart') { const a = { ...everything, geo: q.chartGeo, identifier: ids[Math.floor(q.pick * ids.length)][0] }; return [{ names, '#months0': sum(months(areaMonths(full(a), a, veh), areaKey(q.chartGeo, a.identifier))) }]; }
	if (what === 'chartcustom') { const a = { ...everything, geo: 'custom', lngLats: p.lngLats.slice(0, 1) }; return [{ '#months0': sum(months(areaMonths(full(a), a, veh), 'x', false)) }]; }
	const off = offOf(q), source = what === 'injuries' ? 'hurt' : what;
	return ways(source, what === 'parking' ? 'parkingx' : '').map((files) => {
		const packs = files.map((f) => read(f.path));
		const a = what === 'injuries' ? injuryAnswer(packs, p) : what === 'parking'
			? layerAnswer(packs, p, ([k]) => !off.includes(k), parkingWords, () => files.map((f) => read(f.path.replace('parking', 'parkingx'))))
			: layerAnswer(packs, p, ([k]) => !off.includes(k), summonsWords);
		const c = a.chips(box, STACK_CAP);
		const cols = { parking: ['n', 'first', 'last', 'types'], summons: ['n', 'first', 'last', 'cats', 'codes'], injuries: ['n', 'crashes', 'first', 'last', ...L.GROUPS] }[what];
		return { total: [{ n: a.total }], gridMax: [{ max: a.gridMax(cellSize(zoom)) }], chips: [{ points: c.points, chips: c.chips }],
			'#grid': sum(a.grid(cellSize(zoom), box).map((g) => [g.n, i1(g.lon, 1e9), i1(g.lat, 1e9)])),
			'#points': sum(a.points(box).map((r) => [i1(r.lat, 1e5), i1(r.lon, 1e5), ...cols.map((k) => r[k])])) };
	});
}

/** What differs, in words, or ''. */
function differ(was, is) {
	const n = (v) => v ?? 0;
	if (is.stats && Object.keys(is.stats[0]).some((k) => is.stats[0][k] !== n(was.stats[0][k]))) return `stats ${JSON.stringify([was.stats[0], is.stats[0]])}`;
	if (is.factors) {
		const a = Object.fromEntries(was.factors.map((f) => [f.factor, f.count_factor])), b = Object.fromEntries(is.factors.map((f) => [f.factor, f.count_factor]));
		if (Object.keys({ ...a, ...b }).some((k) => a[k] !== b[k])) return 'factors';
		if (was.factors.some((f, i) => f.count_factor !== is.factors[i].count_factor)) return 'factor order';
	}
	if (is.names) { const a = was.names.map((r) => r.name).sort().join(), b = is.names.map((r) => r.name).sort().join(); if (a !== b) return `names ${a.length} ${b.length}`; }
	for (const k of ['total', 'gridMax', 'chips']) if (is[k] && Object.keys(is[k][0]).some((c) => is[k][0][c] !== n(was[k][0][c]))) return `${k} ${JSON.stringify([was[k], is[k]])}`;
	for (const k of Object.keys(is).filter((c) => c[0] === '#')) {
		const old = was[k] ?? was[k.slice(0, -1)];
		if (k.endsWith('0')) { // leave out the old months of zeros
			const keep = (ls) => ls.filter((l) => l.split('|').slice(-(ls[0].split('|').length - ls[0].split('|').findIndex((c) => /^\d{4}-\d\d$/.test(c)) - 1)).some((c) => c !== '0'));
			const a = keep(old[2]).join('\n'), b = keep(is[k][2]).join('\n');
			if (a !== b) return `${k} ${a.split('\n').find((l, i) => l !== b.split('\n')[i])} / ${b.split('\n').find((l, i) => l !== a.split('\n')[i])}`;
		} else if (old[0] !== is[k][0] || old[1] !== is[k][1]) return `${k}: ${old[0]} rows before, ${is[k][0]} now${old[2] ? ` ${old[2].find((l, i) => l !== is[k][2][i])} / ${is[k][2].find((l, i) => l !== old[2][i])}` : ''}`;
	}
	return '';
}

const [, , count = '2400', seed = '1', folder = 'static/data', part] = process.argv, DATA = resolve(folder);
if (process.argv[1] === me && part) { // one worker's share
	const [k, of, db] = part.split(',');
	const read = reader(DATA), mine = questions(+count, +seed, DATA).filter((_, i) => i % +of === +k), dir = mkdtempSync(join(tmpdir(), 'same-'));
	writeFileSync(join(dir, 'q.json'), JSON.stringify(mine.map((q) => ({ ...old(q, read), show: q.what !== 'map' }))));
	const was = JSON.parse(execFileSync('uv', ['run', '-q', 'tests/old/answers.py', db, join(dir, 'q.json')], { encoding: 'utf8', maxBuffer: 2 ** 30 }));
	rmSync(dir, { recursive: true });
	const bad = [], done = {};
	mine.forEach((q, i) => {
		const w = now(q, read);
		done[q.what] = (done[q.what] ?? 0) + 1;
		w.forEach((a, k2) => { const d = differ(was[i], a); if (d) bad.push(`${q.what} way ${k2}: ${d.slice(0, 700)}\n   ${JSON.stringify({ ...q.p, chartGeo: q.chartGeo }).slice(0, 600)}`); });
	});
	console.log(JSON.stringify({ bad, done }));
} else if (process.argv[1] === me) {
	const db = folder === 'static/data' ? resolve('../data/cache/old-answers.duckdb') : join(DATA, 'old-answers.duckdb'), newest = statSync(join(DATA, 'crashes')).mtimeMs, t0 = Date.now();
	if (!existsSync(db) || statSync(db).mtimeMs < newest) { mkdirSync(join(db, '..'), { recursive: true }); execFileSync('uv', ['run', '-q', 'tests/old/answers.py', '--build', DATA, db], { stdio: 'inherit' }); }
	const of = Math.min(8, Math.ceil(+count / 50));
	const all = await Promise.all(Array.from({ length: of }, (_, k) => new Promise((ok, no) => {
		const c = spawn(process.execPath, [me, count, seed, folder, `${k},${of},${db}`], { stdio: ['ignore', 'pipe', 'inherit'] });
		let out = '';
		c.stdout.on('data', (d) => (out += d));
		c.on('close', (code) => (code ? no(new Error(`part ${k} stopped with ${code}`)) : ok(JSON.parse(out))));
	})));
	const bad = all.flatMap((a) => a.bad), done = {};
	for (const a of all) for (const k in a.done) done[k] = (done[k] ?? 0) + a.done[k];
	console.log(`${count} questions ${JSON.stringify(done)}, ${bad.length} answers differ, ${Math.round((Date.now() - t0) / 1000)} s`);
	for (const b of bad.slice(0, 12)) console.log(b);
	process.exitCode = bad.length ? 1 : 0;
}
