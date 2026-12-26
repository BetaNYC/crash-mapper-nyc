// NYPD station houses (#99): blue shields, shown with the traffic summonses (#120), every house whatever the filters.
import { IMAGE, shieldSVG, visible } from '../stations.js';
import { EMPTY, near, pointer } from './shared.js';

let houses = /** @type {any} */ (null);

/** Above the chips and the crash dots, so a shield is never hidden. */
export async function add(map) {
	const img = new Image();
	img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shieldSVG())}`;
	await img.decode();
	map.addImage(IMAGE, img, { pixelRatio: 2 });
	map.addSource('sh', { type: 'geojson', data: EMPTY });
	map.addLayer({ id: 'sh-shields', type: 'symbol', source: 'sh', layout: { visibility: 'none', 'icon-image': IMAGE,
		'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-anchor': 'bottom' } });
	pointer(map, 'sh-shields');
}
/** @param {any} fc context/station_houses.geojson */
export function update(map, fc) {
	if (houses === fc) return;
	houses = fc;
	map.getSource('sh').setData(visible(fc));
}
export const show = (map, on) => map.setLayoutProperty('sh-shields', 'visibility', on ? 'visible' : 'none');
/** The house under a click, or undefined. */
export const at = (map, point, pad) => { const hit = near(map, point, pad, 'sh-shields')[0]; return hit && houses?.features[hit.properties.k]; };
