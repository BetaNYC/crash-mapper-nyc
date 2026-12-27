// Where the map opens when the link names no place: the whole city, in the middle of the part of the map you can see
// (Noel, 2026-12-27). Worked out for the screen's own size before the map is made, so the map never moves after it draws.
import { shown } from './panels.js';

/** The outer edges of the borough lines (data/boundaries/borough.geojson): west, south, east, north. */
export const CITY = [-74.2556, 40.4961, -73.7, 40.9156];
/** The same without Staten Island: what is always kept on a small screen. */
export const FOUR = [-74.0478, 40.5418, -73.7, 40.9156];
/** A phone: further out than this the city is a small blob, so Staten Island may be cut. A computer or a tablet always shows all of it. */
export const FLOOR = 9.25;
const EDGE = 8; // px between the city and what covers the map

// MapLibre's world is 512 px wide at zoom 0; y grows to the south.
const X = (/** @type {number} */ lon) => (512 * (lon + 180)) / 360;
const Y = (/** @type {number} */ lat) => 256 - (256 / Math.PI) * Math.asinh(Math.tan((lat * Math.PI) / 180));
const lonAt = (/** @type {number} */ x) => (x * 360) / 512 - 180;
const latAt = (/** @type {number} */ y) => (Math.atan(Math.sinh(((256 - y) * Math.PI) / 256)) * 180) / Math.PI;

/** What covers the map's edges, in px: the sizes in ui/Desktop.svelte, ui/Phone.svelte and ui/TopBar.svelte. @param {boolean} phone @param {import('./panels.js').Panels} panels */
export const covered = (phone, panels) => ({ top: 56, left: 0, right: !phone && shown(panels, 'options') ? 300 : 0, bottom: shown(panels, 'stats') ? (phone ? 80 : 120) : 0 });

/**
 * The first view for a map of this size.
 * @param {number} width @param {number} height @param {boolean} phone @param {import('./panels.js').Panels} panels
 * @returns {{ center: [number, number], zoom: number }}
 */
export function openingView(width, height, phone, panels) {
	const c = covered(phone, panels);
	const w = Math.max(width - c.left - c.right - 2 * EDGE, 1), h = Math.max(height - c.top - c.bottom - 2 * EDGE, 1);
	const size = ([west, south, east, north]) => [X(east) - X(west), Y(south) - Y(north)];
	const fit = (box) => Math.log2(Math.min(w / size(box)[0], h / size(box)[1]));
	const all = fit(CITY);
	// two decimals, rounded down, as the link writes it: loading the page again opens the same map
	const zoom = Math.floor((!phone || all >= FLOOR ? all : Math.max(fit(FOUR), FLOOR)) * 100) / 100, px = 2 ** zoom;
	// Each way by itself: all of the city in the middle; if it is too big, its north-east corner stays and Staten Island is
	// cut; if the four boroughs are too big as well, their middle.
	const middle = (city, four, room, keep) => (Math.abs(city[1] - city[0]) * px <= room ? (city[0] + city[1]) / 2
		: Math.abs(four[1] - four[0]) * px <= room ? keep - (Math.sign(keep - city[0]) * room) / 2 / px : (four[0] + four[1]) / 2);
	const x = middle([X(CITY[0]), X(CITY[2])], [X(FOUR[0]), X(FOUR[2])], w, X(CITY[2]));
	const y = middle([Y(CITY[1]), Y(CITY[3])], [Y(FOUR[1]), Y(FOUR[3])], h, Y(CITY[3]));
	// the map's own middle is not the middle of what you see
	return { center: [lonAt(x + (c.right - c.left) / 2 / px), latAt(y + (c.bottom - c.top) / 2 / px)], zoom };
}
