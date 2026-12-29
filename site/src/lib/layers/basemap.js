// The street map, and every layer on it from the bottom up.
import * as maplibregl from 'maplibre-gl';
// MapLibre 6 runs its worker as a separate module; same fix as SLAM-v2's map page.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import * as areas from './areas.js';
import * as dots from './dots.js';
import * as drawing from './drawing.js';
import * as houses from './houses.js';
import * as rings from './rings.js';
import { openingView } from '../opening.js';
import { FONT } from './shared.js';

maplibregl.setWorkerUrl(workerUrl);

/** Light gray basemap, the open stand-in for CARTO light_all. Self-hosted Protomaps later. */
export const STREETS = 'https://tiles.openfreemap.org/styles/positron';
/** When its server does not answer: empty ground in its color, and the browser's own letters. Our layers draw on it as ever. */
const BARE = /** @type {any} */ ({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f2f3f0' } }] });

/**
 * Make the map and its layers. Resolves to nothing once they are there; the map itself comes back at once.
 * @param {HTMLElement} container @param {{ center: number[] | null, zoom: number | null, pitch: number, bearing: number }} at the link's place
 * @param {{ phone: boolean, panels: import('../panels.js').Panels, piles: any[], onclick: (e: any) => void, ondblclick: (e: any) => void, nostreets: (e: any) => void }} o piles: layers/piles.svelte.js
 * nostreets: called when the street map does not come; the map and our layers come anyway
 * @returns {{ map: maplibregl.Map, there: Promise<void> }}
 */
export function makeMap(container, at, { phone, panels, piles, onclick, ondblclick, nostreets }) {
	const first = openingView(container.clientWidth, container.clientHeight, phone, panels);
	const map = new maplibregl.Map({
		container,
		center: /** @type {[number, number]} */ (at.center ?? first.center), zoom: at.zoom ?? (!at.center ? first.zoom : phone ? 10 : 10.5), pitch: at.pitch, bearing: at.bearing,
		attributionControl: { compact: true }
	});
	// Desktop uses the original's own zoom buttons; phones get MapLibre's (+page.svelte hides them on a desktop: a window can change).
	map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
	let streets = /** @type {string[]} */ ([]); // the street map's sources, until a piece of it has come
	fetch(STREETS, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`the street map: HTTP ${r.status}`)))).then((style) => {
		streets = Object.keys(style.sources);
		map.setStyle(style);
	}, (e) => { map.setStyle(BARE); nostreets(e); });
	map.on('sourcedata', (e) => { if (e.tile && streets.includes(e.sourceId)) streets = []; });
	map.on('error', (/** @type {any} */ e) => {
		console.error(e.error);
		if (streets.includes(e.sourceId)) { streets = []; nostreets(e.error); }
	});
	// style.load, not load: load waits for every piece of the street map, and may never come
	const there = new Promise((resolve) => map.once('style.load', async () => {
		areas.addFill(map);
		dots.add(map);
		// The injury disks stand at the crash point itself, so they draw above the crash dots; the other piles stay
		// under, so crashes stay on top and clickable.
		for (const o of piles) o.addLayers(o.cfg.key === 'ij' ? undefined : 'crashes', FONT);
		await houses.add(map);
		areas.addLines(map);
		rings.add(map);
		map.on('click', onclick);
		map.on('dblclick', ondblclick);
		drawing.add(map);
		for (const l of [dots, areas, rings]) l.hover(map);
		resolve(undefined);
	}));
	return { map, there };
}

/**
 * A popup in the original's dark style. Its text scrolls in a box of its own, so the X is never under the scroll bar and never
 * scrolls away; and it opens where nothing covers it, no taller than the room there (#156).
 * @param {maplibregl.Map} map @param {[number, number]} at @param {string} html @param {number} width px
 * @param {{ top: number, right: number, bottom: number, left: number }} padding what covers the map's edges, in px
 */
export function popup(map, at, html, width, padding) {
	const room = (map.getContainer().clientHeight - padding.top - padding.bottom) / 2 - 26; // above or below the spot, less the tip and the box's own edges
	return new maplibregl.Popup({ maxWidth: `${width}px`, className: 'crash-pop', padding }).setLngLat(at)
		.setHTML(`<div class="pop-text" role="region" aria-label="Details" tabindex="0" style="max-height:${Math.min(320, room)}px">${html}</div>`).addTo(map);
}
export const pin = (map, at) => new maplibregl.Marker({ color: '#105b63' }).setLngLat(at).addTo(map);
