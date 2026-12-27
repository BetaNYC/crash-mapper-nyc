// The picked board's top intersections as rings numbered by rank (#83).
import { boardPoints } from '../boardix.js';
import { EMPTY, FONT, near, pointer } from './shared.js';

const LAYER = 'boardix-ring', COLOR = '#105b63';

export function add(map) {
	map.addSource('boardix', { type: 'geojson', data: EMPTY });
	map.addLayer({ id: LAYER, type: 'circle', source: 'boardix',
		paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 6, 16, 11], 'circle-color': '#fff', 'circle-opacity': 0.85,
			'circle-stroke-color': COLOR, 'circle-stroke-width': 2 } });
	map.addLayer({ id: 'boardix-label', type: 'symbol', source: 'boardix',
		layout: { 'text-field': ['to-string', ['get', 'rank']], 'text-font': FONT, 'text-size': 10, 'text-allow-overlap': true, 'symbol-sort-key': ['get', 'rank'] },
		paint: { 'text-color': COLOR } });
}
export const hover = (map) => pointer(map, LAYER);

/** @param {any[]} rows boardix.js boardRows; none = no rings */
export const update = (map, rows = []) => map.getSource('boardix').setData(rows.length ? boardPoints(rows) : EMPTY);
/** The ring under a click, if any (#106). */
export const at = (map, point, pad) => near(map, point, pad, LAYER)[0];
