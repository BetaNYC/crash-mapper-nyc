// The top 50 intersections in each community district (#83), from data/ix_cd.json, which
// pipeline/build.py writes from pick_intersections.py's list. Kept free of browser-only imports
// so the tests can load it in Node.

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

let cache = null;
/** The file, fetched once per page. */
export function loadBoardIx(url) {
	cache ??= fetch(url).then((r) => {
		if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
		return r.json();
	}).catch((e) => { cache = null; throw e; });
	return cache;
}

/** GeoJSON points for the map: one per intersection, with its rank in the district. */
export function boardPoints(rows) {
	return {
		type: 'FeatureCollection',
		features: rows.map((r) => ({
			type: 'Feature', properties: { rank: r.cd_rank, name: r.name },
			geometry: { type: 'Point', coordinates: [r.lon, r.lat] }
		}))
	};
}
