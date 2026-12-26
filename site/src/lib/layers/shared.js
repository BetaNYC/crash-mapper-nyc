// What the map layers share.
export const EMPTY = { type: 'FeatureCollection', features: [] };
/** A font the OpenFreeMap style serves. */
export const FONT = ['Noto Sans Bold'];

/** What a layer drew within `pad` pixels of a point. */
export const near = (map, { x, y }, pad, layer) => map.queryRenderedFeatures([[x - pad, y - pad], [x + pad, y + pad]], { layers: [layer] });

/** A hand over a layer that can be clicked. */
export function pointer(map, layer) {
	map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
	map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
}
