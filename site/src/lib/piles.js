// Piles colored by group, for the summons layer (#84, #102). Ported from BikeStat's chips.js
// (BetaNYC/bikestat, site/src/lib/chips.js, read from origin/main 2026-12-06): mixChips and
// stackColumns, made generic over the group keys so the overlay engine can use them.
//
// Why (Noel, 2026-12-06: "the chips don't load as they should"): before this, every summons pile
// was one color and every 3D column stopped at 12 discs, so a point with 1,103 summonses (6th Ave
// and W 23rd St, Nov 2025 to Sep 2026: 1,003 car, 43 e-bike, 28 bike, 26 truck, 3 ZZZ) stood
// exactly as tall as one with 27, and a point of mostly e-bikes looked the same as one of cars.
//
// - Flat: one chip per summons up to the cap; past it, the cap's chips are shared out in
//   proportion (largest remainder), so a full pile shows the point's mix, total above.
// - Tilted: one column per point, its height in proportion to its count, scaled so the tallest
//   in view is at most maxPx screen pixels. While no pile is scaled down, a pile of up to the cap
//   is one disc per summons with gaps; otherwise each group is one solid segment, stacked in group
//   order. Every disc and segment gets a thin dark rim on its top edge (BikeStat set 8 rim3d),
//   since a fill-extrusion has no outline.
import { discSize, discRing, metersPerPixel, DISC_HEIGHT_PX, DISC_GAP_PX, DISC_SIDES, STACK_CAP } from './parking.js';

/** The tallest column in view is at most this many screen pixels (BikeStat's MAX_COLUMN_PX). */
export const MAX_COLUMN_PX = 300;
/** The shortest column, in screen pixels, so a one-item point still shows when the tallest
 * pile in view scales the rest down (injury disks demo, 2026-12-06: one shared scale across every
 * overlay, so a 1-person pile stands next to an 872-summons column; 2 px was too thin to see). */
export const MIN_COLUMN_PX = 4;
/** The dark rim on each 3D disc's top edge: `out` px wider than the disc, `thick` px tall. */
export const RIM_3D = { out: 1, thick: 0.75 };

const COS_NYC = Math.cos((40.7 * Math.PI) / 180);
const round2 = (v) => Math.round(v * 100) / 100;

/**
 * The groups of a pile's chips, bottom first, in `order`. Up to the cap, one chip per summons.
 * Past it, the cap's chips are shared in proportion; a group with any summonses keeps at least
 * one chip while the cap allows.
 * @param {Record<string, number>} counts by group key
 * @param {string[]} order
 */
export function mixChips(counts, order, cap = STACK_CAP) {
	const k = order.map((g) => Math.max(0, +counts[g] || 0));
	const n = k.reduce((a, b) => a + b, 0);
	if (!n) return [];
	let take;
	if (n <= cap) take = k;
	else {
		const floor1 = k.filter((x) => x > 0).length <= cap;
		const shares = k.map((x) => (x * cap) / n);
		take = shares.map((s, i) => (k[i] && floor1 ? Math.max(1, Math.floor(s)) : Math.floor(s)));
		let left = cap - take.reduce((a, b) => a + b, 0);
		while (left < 0) { const i = take.indexOf(Math.max(...take)); take[i]--; left++; }
		const rest = shares.map((s, i) => [s - Math.floor(s), i]).filter(([, i]) => k[i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
		for (let j = 0; left > 0 && rest.length; j = (j + 1) % rest.length, left--) take[rest[j][1]]++;
	}
	const out = [];
	order.forEach((g, i) => { for (let j = 0; j < take[i]; j++) out.push(g); });
	return out;
}

const point = (lon, lat, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

/** Flat piles: one feature per chip, level `i`, group `g`, the point's total `n`, row `k`.
 * Each row carries its counts by group in `row.g`. */
export function stackChips(rows, order, cap = STACK_CAP) {
	const features = [];
	rows.forEach((r, k) => mixChips(r.g, order, cap).forEach((g, i) => features.push(point(r.lon, r.lat, { i, g, n: r.n, k }))));
	return { type: 'FeatureCollection', features };
}

/** Meters of column per summons at `zoom`: one disc and gap while the tallest pile `maxN` fits in
 * maxPx, less when it does not, so every column stays in proportion. */
export function unitHeight(zoom, maxN, maxPx = MAX_COLUMN_PX) {
	const { step } = discSize(zoom);
	const cap = maxPx * metersPerPixel(zoom);
	return maxN > 0 ? Math.min(step, cap / maxN) : step;
}

/**
 * Tilted piles: features (discs, segments and rims) with base `b` and top `h` in meters, group
 * `g`, total `n`, row `k`, and `rim: 1` on rims; `tops` is each row's label height in meters.
 * @param {{ order: string[], cap?: number, maxPx?: number, rim?: { out: number, thick: number } | null,
 *   sides?: number, dxPx?: number, maxN?: number | null }} o
 */
export function stackColumns(rows, zoom, { order, cap = STACK_CAP, maxPx = MAX_COLUMN_PX, rim = RIM_3D, sides = DISC_SIDES, dxPx = 0, maxN = null }) {
	// maxN: the tallest pile across every overlay in view (sharedMax), so all overlays share one
	// height scale; this overlay's own tallest when not given
	maxN = Math.max(maxN ?? 0, rows.reduce((m, r) => Math.max(m, r.n), 0));
	const unit = unitHeight(zoom, maxN, maxPx);
	const { r: radius, step } = discSize(zoom);
	const scaled = unit < step - 1e-9;
	const thick = unit * (DISC_HEIGHT_PX / (DISC_HEIGHT_PX + DISC_GAP_PX));
	const mpp = metersPerPixel(zoom);
	const minH = MIN_COLUMN_PX * mpp;
	const dLon = (dxPx * mpp) / (111320 * COS_NYC);
	const features = [], tops = [];
	rows.forEach((row, k) => {
		const lon = row.lon + dLon;
		const ring = discRing(lon, row.lat, radius, sides);
		const hole = rim ? [...ring].reverse() : null;
		const outer = rim ? discRing(lon, row.lat, radius + rim.out * mpp, sides) : null;
		const poly = (props) => {
			features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { n: row.n, k, ...props } });
			if (rim) features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [outer, hole] },
				properties: { n: row.n, k, rim: 1, i: props.i, g: props.g, b: round2(Math.max(props.b, props.h - rim.thick * mpp)), h: props.h } });
		};
		if (!scaled && row.n <= cap) {
			mixChips(row.g, order, cap).forEach((g, i) => poly({ i, g, b: round2(i * unit), h: round2(i * unit + thick) }));
			tops.push(round2(Math.min(row.n, cap) * unit + 8 * mpp));
			return;
		}
		// solid segments, one per group; a column never shorter than minH
		const total = order.reduce((a, g) => a + Math.max(0, +row.g[g] || 0), 0);
		if (!total) { tops.push(0); return; }
		const height = Math.max(total * unit, minH);
		let at = 0, i = 0;
		for (const g of order) {
			const c = Math.max(0, +row.g[g] || 0);
			if (!c) continue;
			const b = (at / total) * height, h = ((at + c) / total) * height;
			poly({ i: i++, g, b: round2(b), h: round2(h) });
			at += c;
		}
		tops.push(round2(height + 8 * mpp));
	});
	return { fc: { type: 'FeatureCollection', features }, unit, tops, scaled };
}

/** One feature per point for the total above a pile; `top` is its height in meters when tilted. */
export function labelFeatures(rows, tops = null) {
	const features = rows.map((r, k) => point(r.lon, r.lat, { n: r.n, k, top: tops ? tops[k] : 0 }));
	features.sort((a, b) => b.properties.n - a.properties.n);
	return { type: 'FeatureCollection', features };
}

/**
 * Where a pile stands when several overlays are on (injury disks demo, 2026-12-06: three side by
 * side). Overlays on are ordered by `side` (parking -1, injuries 0, summons 1), spread 2 * sidePx
 * apart around the true point: two on are -sidePx and +sidePx as before, three are -2, 0, +2 sidePx.
 * @param {number} sidePx overlay.svelte.js SIDE_PX  @param {number} side this overlay's `side`  @param {number[]} sidesOn the `side` of every overlay on, this one included
 */
export function sideOffset(sidePx, side, sidesOn) {
	const on = [...new Set(sidesOn)].sort((a, b) => a - b);
	if (on.length < 2) return 0;
	return (on.indexOf(side) - (on.length - 1) / 2) * 2 * sidePx;
}

/**
 * ONE height scale in 3D (Noel, 2026-12-06): summons, injury disks and parking columns all use the
 * same meters per item, set by the tallest pile in view across every overlay drawn as piles, so
 * piles can be compared by height. `piles` is each overlay's rows (empty when it is off, or drawn
 * as grid circles). Returns that tallest count.
 * @param {Array<Array<{ n: number }>>} piles
 */
export function sharedMax(piles) {
	return piles.reduce((m, rows) => rows.reduce((a, r) => Math.max(a, r.n), m), 0);
}
