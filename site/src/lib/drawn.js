// Areas people draw themselves (#86): up to two, each { name, ring }, ring = [[lng, lat], ...].
// Kept free of browser-only imports so the tests can load it in Node. The state is drawn.svelte.js.

export const MAX_DRAWN = 2;
const KEYS = [['lngLats', 'area1'], ['lngLats2', 'area2']]; // lngLats is the original's own link key

/** Ray casting; ring is [[lng, lat], ...]. */
export function inside([x, y], ring) {
	let hit = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j];
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
	}
	return hit;
}

/** The name shown: the one typed, or "Area 1" / "Area 2". */
export const areaName = (list, i) => list[i]?.name?.trim() || `Area ${i + 1}`;

const isRing = (r) => Array.isArray(r) && r.length > 2 && r.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));

/** The areas in a link. A link with one shape and no name (an older one, or crashmapper.org's) still opens. */
export function readDrawn(q) {
	const out = [];
	for (const [shape, name] of KEYS) {
		let ring;
		try { ring = JSON.parse(decodeURIComponent(q.get(shape) ?? '')); } catch { continue; }
		if (isRing(ring)) out.push({ name: (q.get(name) ?? '').slice(0, 40), ring });
	}
	return out;
}

/** Put the areas in a link. */
export function writeDrawn(q, list) {
	list.forEach((a, i) => {
		q.set(KEYS[i][0], encodeURIComponent(JSON.stringify(a.ring)));
		if (a.name.trim()) q.set(KEYS[i][1], a.name.trim());
	});
}
