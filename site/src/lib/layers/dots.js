// The crash dots: one circle per place and pair of street names, sized by its crashes.
// Every layer module has the same functions: add (once, when the map is there), update, and what a click needs.
import { EMPTY, near, pointer } from './shared.js';

// Same colors and size steps as nyc-crash-mapper/src/constants/cartocss.js
const FATALITY = '#e31a1c'; // #110: bright red (was the original's #f03b20, too close to the injury orange)
const INJURY = '#fd8d3c';
const NONE = '#fecc5c';
const LAYER = 'crashes';

const killed = (r) => r.persons_killed > 0 || r.cyclist_killed > 0 || r.pedestrian_killed > 0 || r.motorist_killed > 0;
const injured = (r) => r.persons_injured > 0 || r.cyclist_injured > 0 || r.pedestrian_injured > 0 || r.motorist_injured > 0;
let rows = /** @type {any[]} */ ([]); // a dot's `k` is its place here, so the map carries four numbers, not seventeen

export function add(map) {
	map.addSource(LAYER, { type: 'geojson', data: EMPTY });
	map.addLayer({
		id: LAYER, type: 'circle', source: LAYER,
		layout: { 'circle-sort-key': ['get', 'rank'] },
		paint: {
			'circle-color': ['get', 'color'],
			'circle-opacity': 0.9,
			// cartocss marker-width (diameter) halved: >8 24, <=1 8, <=2 12, <=3 16, <=5 20, else 8
			'circle-radius': ['case', ['>', ['get', 'total_crashes'], 8], 12, ['<=', ['get', 'total_crashes'], 1], 4,
				['<=', ['get', 'total_crashes'], 2], 6, ['<=', ['get', 'total_crashes'], 3], 8, ['<=', ['get', 'total_crashes'], 5], 10, 4],
			'circle-stroke-color': '#FFFAD5',
			'circle-stroke-width': 0.7
		}
	});
}
export const hover = (map) => pointer(map, LAYER);

/** @param {any[]} list data/crashes.js mapAnswer rows */
export function update(map, list) {
	rows = list;
	map.getSource(LAYER).setData({
		type: 'FeatureCollection',
		features: rows.map((r, k) => ({
			type: 'Feature',
			geometry: { type: 'Point', coordinates: [r.longitude, r.latitude] },
			properties: { k, total_crashes: r.total_crashes, color: killed(r) ? FATALITY : injured(r) ? INJURY : NONE,
				// draw order: fatalities on top, then injuries; smaller circles above bigger ones
				rank: (killed(r) ? 3 : injured(r) ? 2 : 1) * 1000 - Math.min(r.total_crashes, 999) }
		}))
	});
}
/** 'visible' or 'none': the injury disks stand in for the dots (injuries.js crashDotsVisibility). */
export function show(map, visibility) {
	map.setLayoutProperty(LAYER, 'visibility', visibility);
	/** @type {any} */ (window).__crashmapperDots = map.getLayoutProperty(LAYER, 'visibility'); // read back, for the browser checks
}

/** Every crash group drawn at the tapped point, fatalities first, or null. The same corner can be two groups when
 * the NYPD wrote the streets in a different order (CHAMBERS ST & CENTRE ST, CENTRE ST & CHAMBERS ST). */
export function groupsAt(map, point, pad) {
	const hits = near(map, point, pad, LAYER);
	if (!hits.length) return null;
	const top = hits.reduce((a, b) => (b.properties.rank > a.properties.rank ? b : a));
	const [x, y] = top.geometry.coordinates, seen = new Set();
	return hits.filter((h) => {
		const [hx, hy] = h.geometry.coordinates, r = rows[h.properties.k], k = `${r?.on_street_name}|${r?.cross_street_name}`;
		if (!r || hx !== x || hy !== y || seen.has(k)) return false;
		seen.add(k);
		return true;
	}).map((h) => ({ ...rows[h.properties.k], rank: h.properties.rank })).sort((a, b) => b.rank - a.rank);
}
