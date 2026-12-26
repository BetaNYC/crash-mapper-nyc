// The street map, and every layer on it from the bottom up.
import * as maplibregl from 'maplibre-gl';
// MapLibre 6 runs its worker as a separate module; same fix as SLAM-v2's map page.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import * as areas from './areas.js';
import * as dots from './dots.js';
import * as drawing from './drawing.js';
import * as houses from './houses.js';
import * as rings from './rings.js';
import { FONT } from './shared.js';

maplibregl.setWorkerUrl(workerUrl);

/**
 * Make the map and its layers. Resolves to nothing once they are there; the map itself comes back at once.
 * @param {HTMLElement} container @param {{ center: number[] | null, zoom: number | null, pitch: number, bearing: number }} at the link's place
 * @param {{ phone: boolean, piles: any[], onclick: (e: any) => void, ondblclick: (e: any) => void }} o piles: layers/piles.svelte.js
 * @returns {{ map: maplibregl.Map, there: Promise<void> }}
 */
export function makeMap(container, at, { phone, piles, onclick, ondblclick }) {
	const map = new maplibregl.Map({
		container,
		// Light gray basemap, the open stand-in for CARTO light_all. Self-hosted Protomaps later.
		style: 'https://tiles.openfreemap.org/styles/positron',
		center: /** @type {[number, number]} */ (at.center ?? [-73.96, 40.71]), zoom: at.zoom ?? (phone ? 10 : 10.5), pitch: at.pitch, bearing: at.bearing,
		attributionControl: { compact: true }
	});
	// Desktop uses the original's own zoom buttons; phones get MapLibre's.
	if (phone) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
	const there = new Promise((resolve) => map.on('load', async () => {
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

/** A popup in the original's dark style. */
export const popup = (map, at, html, maxWidth) => new maplibregl.Popup({ maxWidth, className: 'crash-pop' }).setLngLat(at).setHTML(html).addTo(map);
export const pin = (map, at) => new maplibregl.Marker({ color: '#105b63' }).setLngLat(at).addTo(map);
