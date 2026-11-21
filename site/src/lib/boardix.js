// The top 50 intersections in each community district (#83), from data/ix_cd.json, which
// pipeline/build.py writes from pick_intersections.py's list. Kept free of browser-only imports
// so the tests can load it in Node.

/** "306", "Brooklyn, Community Board 306" or 306 -> "306" when it is one of the 59 districts
 * (district number 1-18); Joint Interest Areas (164, 226, ...) and anything else -> ''. */
export function boardId(key) {
	const m = String(key ?? '').match(/(\d{3})$/);
	if (!m) return '';
	const boro = +m[1][0], n = +m[1].slice(1);
	return boro >= 1 && boro <= 5 && n >= 1 && n <= 18 ? m[1] : '';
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
