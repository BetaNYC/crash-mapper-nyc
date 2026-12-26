// Small packs for the tests, in the shape core/packed.js gives (pipeline/build_packs.py writes the real ones).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { monthName, monthNumber } from '../src/lib/data/plan.js';

/** The folder of the build that a data folder's meta.json names. */
export const buildDir = (data) => join(data, 'packs', JSON.parse(readFileSync(join(data, 'meta.json'), 'utf8')).build);

const list = () => { const a = []; return Object.assign((v) => { const k = JSON.stringify(v); let i = a.findIndex((x) => JSON.stringify(x) === k); if (i < 0) i = a.push(v) - 1; return i; }, { all: a }); };

/** One place per crash. veh: bits (1 car, 2 truck, 4 motorcycle, 8 bicycle, 16 suv, 32 bus or van, 64 e-bike, 128 other). */
export function crashPack(crashes) {
	const first = Math.min(...crashes.map((c) => monthNumber(c.month ?? '2026-11'))), harms = list(), lists = list(), areas = list(), streets = list(), factors = list();
	const each = (f) => crashes.map(f);
	const columns = {
		n: each(() => 1), lon: each((c) => Math.round((c.lon ?? 0) * 1e7)), lat: each((c) => Math.round((c.lat ?? 0) * 1e7)),
		nopoint: crashes.flatMap((c, i) => (c.lon == null ? [i] : [])), off: crashes.flatMap((c, i) => (c.lon == null || c.off ? [i] : [])),
		on: each((c) => streets(c.on ?? '')), cross: each((c) => streets(c.cross ?? '')),
		area: each((c) => areas([c.boro ?? '', c.cb ?? '', c.cc ?? '', c.nta ?? '', c.pct ?? '', c.assembly ?? '', c.senate ?? '', c.ix ?? []])),
		month: each((c) => monthNumber(c.month ?? '2026-11') - first), veh: each((c) => c.veh ?? 1), harm: each((c) => harms(c.harm ?? [0, 0, 0, 0, 0, 0, 0, 0])),
		list: each((c) => lists((c.factors ?? []).map(factors)))
	};
	return { columns, meta: { from: monthName(first), harms: harms.all, lists: lists.all, areas: areas.all, streets: streets.all, factors: factors.all } };
}

/** Rows of [lon, lat (x 100,000), board, month, kind, count, address], sorted by place. `extra` is the addresses' pack. */
export function pointPack(rows) {
	const first = Math.min(...rows.map((r) => monthNumber(r[3]))), kinds = list(), areas = list(), addrs = list(), places = [];
	for (const [lon, lat, board] of rows) {
		const p = places[places.length - 1];
		if (p?.lon === lon && p.lat === lat) p.n++; else places.push({ lon, lat, n: 1, area: areas(['', board, '', '', '', '', '', []]) });
	}
	const col = (k) => places.map((p) => p[k]);
	return { columns: { n: col('n'), lon: col('lon'), lat: col('lat'), area: col('area'), month: rows.map((r) => monthNumber(r[3]) - first), kind: rows.map((r) => kinds(r[4])), count: rows.map((r) => r[5]) },
		meta: { from: monthName(first), kinds: kinds.all, areas: areas.all }, extra: { columns: { addr: rows.map((r) => addrs(r[6] ?? '')) }, meta: { addrs: addrs.all } } };
}

/** The map page's own code, wherever a part of it lives: the page, its panels, its logic and its layers. */
export const pageSource = () => ['src/routes/+page.svelte', 'src/lib/crashmap.svelte.js',
	...['ui', 'layers', 'state'].flatMap((d) => readdirSync(`src/lib/${d}`).map((f) => `src/lib/${d}/${f}`))].map((f) => readFileSync(f, 'utf8')).join('\n');
