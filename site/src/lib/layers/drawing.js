// The areas people draw (#86), and the one being drawn.
import { areaName } from '../drawn.js';
import { EMPTY, FONT } from './shared.js';

const COLOR = '#105b63';
const line = (ring) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } });
const points = (ring) => ring.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));

export function add(map) {
	map.addSource('draw', { type: 'geojson', data: EMPTY });
	map.addLayer({ id: 'draw-fill', type: 'fill', source: 'draw', filter: ['==', '$type', 'Polygon'], paint: { 'fill-color': COLOR, 'fill-opacity': 0.08 } });
	map.addLayer({ id: 'draw-line', type: 'line', source: 'draw', filter: ['==', '$type', 'LineString'], paint: { 'line-color': COLOR, 'line-width': 2.5, 'line-dasharray': [2, 1] } });
	map.addLayer({ id: 'draw-pts', type: 'circle', source: 'draw', filter: ['all', ['==', '$type', 'Point'], ['!has', 'name']], paint: { 'circle-radius': 4, 'circle-color': '#fff', 'circle-stroke-color': COLOR, 'circle-stroke-width': 2 } });
	map.addLayer({ id: 'draw-label', type: 'symbol', source: 'draw', filter: ['has', 'name'],
		layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 13, 'text-allow-overlap': true },
		paint: { 'text-color': COLOR, 'text-halo-color': '#fff', 'text-halo-width': 2 } });
}

/**
 * Draw the finished areas and the one in progress. Two areas carry their names.
 * @param {{ list: { name: string, ring: number[][] }[], again: number, draft: number[][] }} d list: the finished
 *   ones to show; again: which of them is being drawn again (-1: none); draft: the points so far
 */
export function update(map, { list, again, draft }) {
	const done = list.flatMap(({ ring }, i) => {
		if (i === again) return [];
		const mid = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length);
		return [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } }, line([...ring, ring[0]]), ...points(ring),
			...(list.length > 1 ? [{ type: 'Feature', properties: { name: areaName(list, i) }, geometry: { type: 'Point', coordinates: mid } }] : [])];
	});
	map.getSource('draw').setData({ type: 'FeatureCollection', features: [...done, ...(draft.length > 1 ? [line(draft)] : []), ...points(draft)] });
}
