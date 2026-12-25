// The top 50 intersections in each community district (#83), from data/ix_cd.json, which
// pipeline/build.py writes from pick_intersections.py's list. Kept free of browser-only imports
// so the tests can load it in Node.
import { monthYear } from './ixlist.js';
import { inside } from './drawn.js';

/** "306", "Brooklyn, Community Board 306", 164 -> "306", "164": a community district or a Joint
 * Interest Area (park or airport, numbers above 18; #83). Whether it has a list is up to the file. */
export function boardId(key) {
	const m = String(key ?? '').match(/(?:^|\D)([1-5]\d{2})$/);
	return m && +m[1].slice(1) >= 1 ? m[1] : '';
}

/** "Central Park (Joint Interest Area 164)" for a park or airport the file names; otherwise the fallback. */
export function areaTitle(data, id, fallback) {
	const a = data?.areas?.[id];
	return a?.jia && a.name ? `${a.name} (Joint Interest Area ${id})` : fallback;
}

const n = (v) => Number(v ?? 0).toLocaleString('en-US');
/** One plain sentence on how much of a park or airport the list can cover, or '' when it need not
 * be said (a district with a full list). */
export function coverageLine(data, id, shown) {
	const a = data?.areas?.[id];
	if (!a || (!a.jia && shown >= 50)) return '';
	const where = a.jia && a.name ? a.name : 'This area';
	if (!a.crashes) return `${where}: no crash that injured or killed someone was mapped here in these 24 months.`;
	const off = a.crashes_off_corner
		? ` ${n(a.crashes_off_corner)} of them were more than 90 feet from any street corner on NYC Planning's map, for example on a highway, parkway, park drive or airport road, and are in no list.`
		: ' Every one of them is within 90 feet of a street corner.';
	return `${where}: ${n(a.corners)} street corner${a.corners === 1 ? '' : 's'} on NYC Planning's map are inside it or on its edge, and ${n(a.crashes)} crash${a.crashes === 1 ? '' : 'es'} that injured or killed someone were mapped inside it in these 24 months.${off}`;
}

/** One district's rows as objects, in rank order; [] when the file has none for it. */
export function boardRows(data, id) {
	const rows = data?.boards?.[id];
	if (!rows) return [];
	return rows.map((r) => Object.fromEntries(data.cols.map((c, i) => [c, r[i]])));
}

/** The worst places inside a drawn area (#124), from ix_all.json: every place with a counted crash,
 * worst first. A place is in when its corner is inside the shape. */
export function rowsInside(data, ring, max) {
	const lon = data.cols.indexOf('lon'), lat = data.cols.indexOf('lat'), out = [];
	for (const r of data.rows) {
		if (inside([r[lon], r[lat]], ring) && out.push(Object.fromEntries(data.cols.map((c, i) => [c, r[i]]))) === max) break;
	}
	return out;
}

const cache = new Map();
/** A list file, fetched once per page. */
export function loadBoardIx(url) {
	if (!cache.has(url)) cache.set(url, fetch(url).then((r) => {
		if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
		return r.json();
	}).catch((e) => { cache.delete(url); throw e; }));
	return cache.get(url);
}

/** The file with a boundary type's lists (#123), or '' for intersections, which have none. */
export const ixFile = (geo) => (geo === 'intersection' ? '' : geo === 'community_board' ? 'ix_cd.json' : `ix_${geo}.json`);
/** A chart page's area key -> its id in that file: "City Council 22" -> "22", "Astoria (Central)" as is. */
export const ixAreaId = (geo, key) => (geo === 'community_board' ? boardId(key)
	: geo === 'borough' || geo === 'neighborhood' ? String(key ?? '') : String(key ?? '').match(/(\d+)$/)?.[1] ?? '');

/** GeoJSON points for the map: one per intersection, with its rank in the district. */
export function boardPoints(rows) {
	return {
		type: 'FeatureCollection',
		features: rows.map((r) => ({
			// #106: every column rides along, so a tap on the ring can show the row's counts.
			type: 'Feature', properties: { ...r, rank: r.cd_rank },
			geometry: { type: 'Point', coordinates: [r.lon, r.lat] }
		}))
	};
}

/** "7 pedestrians, 3 cyclists, 9 motorists" (only the ones above zero; the rest of the total is "other"). */
export function modes(r, what) {
	const parts = [];
	const add = (v, one, many) => { if (v > 0) parts.push(`${n(v)} ${v === 1 ? one : many}`); };
	add(r[`pedestrians_${what}`], 'pedestrian', 'pedestrians');
	add(r[`cyclists_${what}`], 'cyclist', 'cyclists');
	add(r[`motorists_${what}`], 'motorist', 'motorists');
	add(r[`persons_${what}`] - r[`pedestrians_${what}`] - r[`cyclists_${what}`] - r[`motorists_${what}`], 'other', 'others');
	return parts.join(', ');
}

// #106: what a click or tap on a numbered ring says: its rank, the corner, and the row's own counts.
// w: the list's window (meta.json `intersections`), so the note names its real months.
export function ringCard(p, w) {
	return {
		title: `${p.rank}. ${p.name}`,
		lines: [
			`${n(p.crashcount)} crash${p.crashcount === 1 ? '' : 'es'} that injured or killed someone`,
			`${n(p.persons_injured)} injured${p.persons_injured ? ` (${modes(p, 'injured')})` : ''}`,
			...(p.persons_killed ? [`${n(p.persons_killed)} killed (${modes(p, 'killed')})`] : [])
		],
		note: w?.window_start && w?.window_end
			? `Counts are for ${monthYear(w.window_start)} to ${monthYear(w.window_end)}, the months used to build the list, not the dates picked.`
			: "Counts are for the list's 24 months, not the dates picked."
	};
}

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The desktop popup for a ring, as HTML. */
export function ringPopup(p, w) {
	const c = ringCard(p, w);
	return `<div class="pop bix"><h4>${esc(c.title)}</h4>${c.lines.map((l) => `<p>${esc(l)}</p>`).join('')}<p class="pk-note">${esc(c.note)}</p></div>`;
}
