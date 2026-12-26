// Questions the pages ask: work out which files hold the answer, load them, add them up.
import { INDEX, get, getIndex, getOne, isHere, peek } from './store.js';
import { boardsFor, hasArea, monthName, needsIndex, plan } from './plan.js';
import { csvParts, mapAnswer, sourcesFor, totalsAnswer } from './crashes.js';
import { injuryAnswer, layerAnswer } from './points.js';
import { areaMonths, rankMonths, seenTest, totalsMonths } from './months.js';
import { parkingWords } from '../parking.js';
import { loadWords, summonsWords } from '../summons.js';
import { areaKey } from '../chart/names.js';

/** Past this many bytes (before gzip) of crashes, the totals come first, from their own small file. */
const TOTALS_FIRST = 1.5e6;

/** The list of files, when the question needs it or it is here anyway: a year that is here holds its months. */
const indexFor = (p) => (needsIndex(p) || isHere(INDEX) ? getIndex() : null);

/** Quietly fetch the newest year (about 330 KB), so changing dates or areas in it takes no wait. */
export async function readAhead(year) {
	const index = await getIndex(), path = `hurt/y/${year}`;
	if (index.size.hurt.y[year] && !(/** @type {any} */ (navigator).connection?.saveData)) await get([{ path, size: index.size.hurt.y[year] }]);
}

/** The totals file for a question, or '' when it needs the crashes themselves. */
function totalsFor(index, p) {
	if (!hasArea(p)) return 'totals/citywide.json';
	return p.geo === 'borough' && index.areas.borough[p.identifier] ? `totals/${p.identifier}.json` : '';
}

/**
 * The map: { rows, stats, factors }.
 * @param {any} p the map's filters
 * @param {{ onProgress?: (p: any) => void, onTotals?: (a: any) => void }} [o] onTotals: the numbers, early,
 *   while the dots of a long range are still on their way
 */
export async function askMap(p, { onProgress, onTotals } = {}) {
	const index = await indexFor(p);
	const files = sourcesFor(p.filterType).flatMap((s) => plan(index, p, s, { here: isHere }));
	const missing = files.reduce((n, f) => n + (isHere(f.path) ? 0 : f.size), 0);
	const totals = missing > TOTALS_FIRST && onTotals && totalsFor(index, p);
	if (totals) await getOne(totals).then((t) => onTotals(totalsAnswer(t, p)), () => {}); // the crashes give the same numbers later
	return mapAnswer(await get(files, onProgress), p);
}

/** The CSV of the crashes the map counts, in pieces; [] when there are none. */
export async function askCsv(p, onProgress) {
	const index = await indexFor(p);
	const files = sourcesFor(p.filterType).flatMap((s) => plan(index, p, s, { here: isHere, with: `${s}x` }).map((f) => ({ ...f, source: s })));
	const extras = files.map((f) => {
		const path = f.path.replace(f.source, `${f.source}x`), [source, cut, key] = path.split('/');
		return { path, size: index?.size[source]?.[cut]?.[key] ?? 0 };
	});
	const got = await get([...files, ...extras], onProgress);
	return csvParts(got.slice(0, files.length), got.slice(files.length), p);
}

/** Turn a layer on: load its months, years or boards, and count them (overlay.svelte.js). */
const openLayer = (source, words, extra = '') => async (p, off, onProgress) => {
	const index = await getIndex(), files = plan(index, p, source, { here: isHere });
	const packs = await get(files, onProgress);
	const more = files.map((f) => ({ path: f.path.replace(source, extra), size: 0 }));
	return {
		answer: layerAnswer(packs, p, ([kind]) => !off.includes(kind), words, () => (extra && peek(more)) || []),
		words: extra ? () => get(more) : undefined
	};
};
export const openParking = openLayer('parking', parkingWords, 'parkingx');
const openRows = openLayer('summons', summonsWords);
export const openSummons = async (...ask) => (await Promise.all([openRows(...ask), loadWords()]))[0];
export async function openInjuries(p, _off, onProgress) {
	const index = await indexFor(p);
	return { answer: injuryAnswer(await get(plan(index, p, 'hurt', { here: isHere }), onProgress), p) };
}

/** Every crash that hurt someone in one area, since 2012: that area's boards. */
const EVER = { startDate: monthName(0), endDate: monthName(99999) };
const areaFiles = (index, a) => boardsFor(index, a).filter((b) => index.size.hurt.b[b]).map((b) => ({ path: `hurt/b/${b}`, size: index.size.hurt.b[b] }));

/**
 * What a chart page needs. `read` gives the files asked for; a file that is not here yet is undefined.
 * @param {{ view: string, geo: string, primary: string, secondary: string, reference: string, vehicles: Record<string, boolean>, rings: number[][][] }} q
 */
function chart(q, index, read) {
	const areas = index.areas[q.geo], seen = seenTest(q.vehicles);
	const names = Object.keys(areas).filter((id) => seen(areas[id][0])).map((id) => areaKey(q.geo, id));
	const none = { geo: q.geo, names, entities: [], citywide: [], primary: [], secondary: [], reference: [], drawn: [] };
	if (q.view === 'rank') {
		const [rank] = read([{ path: `rank/${q.geo}.json` }]);
		if (!rank) return none;
		// by month, then name: the newest month last, as the old query gave them
		const entities = rankMonths(rank, q.vehicles).flatMap(({ id, rows }) => rows.map((r) => ({ ...r, [q.geo]: areaKey(q.geo, id) })))
			.sort((a, b) => (a.year_month < b.year_month ? -1 : a.year_month > b.year_month ? 1 : a[q.geo] < b[q.geo] ? -1 : 1));
		return { ...none, entities };
	}
	const total = (name) => { const [t] = read([{ path: `totals/${name}.json` }]); return t ? totalsMonths(t, q.vehicles) : []; };
	const months = (a) => { const packs = read(areaFiles(index, a)); return packs.includes(undefined) ? [] : areaMonths(packs, a, q.vehicles); };
	const area = (key) => {
		const id = key && Object.keys(areas).find((i) => areaKey(q.geo, i) === key);
		return !id ? [] : q.geo === 'borough' ? total(id) : months({ ...EVER, geo: q.geo, identifier: id });
	};
	const citywide = total('citywide'), boro = Object.keys(index.areas.borough).find((b) => b.toLowerCase() === q.reference);
	return { ...none, citywide, primary: area(q.primary), secondary: area(q.secondary), reference: boro ? total(boro) : citywide,
		drawn: q.rings.map((ring) => months({ ...EVER, geo: 'custom', identifier: '', lngLats: [ring] })) };
}

/** A chart page's numbers from what is here now, and the files still missing. null: not even the list is here. */
export function peekChart(q) {
	const index = peek([{ path: INDEX }])?.[0];
	if (!index) return null;
	const missing = [];
	const answer = chart(q, index, (files) => { missing.push(...files.filter((f) => !isHere(f.path))); return files.map((f) => peek([f])?.[0]); });
	return { answer, missing };
}

/** The same with every file loaded. */
export async function askChart(q, onProgress) {
	await getIndex();
	await get(/** @type {any} */ (peekChart(q)).missing, onProgress);
	return /** @type {any} */ (peekChart(q)).answer;
}
