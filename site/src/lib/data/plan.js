// Which small files answer a question (made by pipeline/build_packs.py, listed in packs/index.json).
// Every pack holds whole rows and each row carries its month, so any mix of packs gives the same count
// as long as no row is in two of them: months and years never overlap, and neither do boards.

/** Months are counted from year 0, so two months subtract. '2026-11' -> 24322 */
export const monthNumber = (ym) => +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1;
export const monthName = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;

const boxOf = (ring) => {
	const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
	return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

/** Does the question name an area? A drawn area with no shape yet counts the whole city. */
export const hasArea = (p) => (p.geo === 'custom' ? p.lngLats?.length > 0 : p.geo !== 'citywide' && !!p.identifier);

/** The community boards that hold every point of an area. */
export function boardsFor(index, p) {
	if (p.geo === 'custom')
		return Object.keys(index.boards).filter((b) => {
			const [w, s, e, n] = index.boards[b];
			return p.lngLats.map(boxOf).some(([x0, y0, x1, y1]) => x0 <= e && x1 >= w && y0 <= n && y1 >= s);
		});
	const list = index.areas[p.geo] ?? {};
	// a borough matches part of its name, any case, as the original's ILIKE did
	const ids = p.geo === 'borough' ? Object.keys(list).filter((b) => b.toLowerCase().includes(p.identifier.toLowerCase())) : [p.identifier];
	return [...new Set(ids.flatMap((id) => list[id]?.slice(1) ?? []))];
}

/**
 * The packs of one source to load, the fewest new bytes: the range's months or whole years, or, with an
 * area, that area's boards.
 * @param {any} index packs/index.json; null while it is not here, which is fine for up to three months
 * @param {{ startDate: string, endDate: string, geo: string, identifier: string, lngLats?: number[][][] }} p
 * @param {string} source 'hurt' | 'none' | 'parking' | 'summons'
 * @param {{ here?: (path: string) => boolean, with?: string }} [o] here: is it loaded already? with: the
 *   source whose packs must come along, row for row (the CSV's columns, the addresses)
 * @returns {{ path: string, size: number }[]}
 */
export function plan(index, p, source, { here = () => false, with: extra = '' } = {}) {
	const from = monthNumber(p.startDate), to = monthNumber(p.endDate);
	const months = Array.from({ length: to - from + 1 }, (_, i) => monthName(from + i));
	if (!index) return months.map((m) => ({ path: `${source}/m/${m}`, size: 0 }));
	const file = (cut) => (key) => ({ path: `${source}/${cut}/${key}`, size: index.size[source]?.[cut]?.[key] ?? 0 });
	const size = (cut, key) => index.size[source]?.[cut]?.[key];
	const cost = (list) => list.reduce((n, f) => n + (here(f.path) ? 0 : f.size), 0);
	const both = (cut) => !extra || index.size[extra]?.[cut];

	const byYear = new Map();
	for (const m of months) if (size('m', m)) byYear.set(m.slice(0, 4), [...(byYear.get(m.slice(0, 4)) ?? []), m]);
	const time = [...byYear].flatMap(([year, ms]) => {
		const small = ms.map(file('m')), whole = [file('y')(year)];
		return both('y') && size('y', year) && cost(whole) < cost(small) ? whole : small;
	});
	if (!hasArea(p) || !both('b')) return time;
	const boards = boardsFor(index, p).filter((b) => size('b', b)).map(file('b'));
	return cost(boards) < cost(time) ? boards : time;
}

/** Up to three months need no list of files: the first visit loads one small file and nothing else. */
export const needsIndex = (p) => monthNumber(p.endDate) - monthNumber(p.startDate) > 2;
