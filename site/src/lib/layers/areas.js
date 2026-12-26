// The boundary lines of the type picked, and the picked area's thick outline.
import { boxOf, polygonsOf } from '../core/shapes.js';
import { EMPTY, pointer } from './shared.js';

const NOBODY = '__none__';
let shapes = /** @type {any} */ (EMPTY);

/** The see-through fill a click lands on: under the dots. */
export function addFill(map) {
	map.addSource('area', { type: 'geojson', data: EMPTY });
	map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#000', 'fill-opacity': 0.02 } });
}
/** The lines: above the dots, so areas stay readable where crashes are dense. */
export function addLines(map) {
	map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#333', 'line-width': 1.2, 'line-opacity': 0.8 } });
	map.addLayer({ id: 'area-selected', type: 'line', source: 'area', paint: { 'line-color': '#111', 'line-width': 3 }, filter: ['==', 'identifier', NOBODY] });
}
export const hover = (map) => pointer(map, 'area-fill');

/** @param {any} [fc] the boundary type's shapes; none = no lines */
export function update(map, fc = EMPTY) {
	shapes = fc;
	map.getSource('area').setData(fc);
	pick(map, '');
}
/** Outline one area. Gives back its box, or null. */
export function pick(map, id) {
	map.setFilter('area-selected', ['==', ['get', 'identifier'], id || NOBODY]);
	const shape = id && shapes.features.find((x) => String(x.properties.identifier) === id);
	return shape ? boxOf(polygonsOf(shape).flat(2)) : null;
}
/** The area under a click: its id, or ''. */
export const at = (map, point) => String(map.queryRenderedFeatures(point, { layers: ['area-fill'] })[0]?.properties.identifier ?? '');
