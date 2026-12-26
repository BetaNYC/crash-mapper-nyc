// Counting for the map layers drawn as circles and piles (overlay.svelte.js): 311 parking complaints,
// NYPD summonses and the injury disks. One answer object per choice of dates, area and types; it gives
// the total, circles added up on a grid, and the piles in a box. Points are degrees x 100,000.
import { monthNumber } from './plan.js';
import { placeTest, scan } from './crashes.js';
import { GROUP_ORDER, groupsOn } from '../injuries.js';

/** A box in degrees, in the points' whole numbers. */
const wide = ([[w, s], [e, n]]) => [Math.floor(w * 1e5), Math.floor(s * 1e5), Math.ceil(e * 1e5), Math.ceil(n * 1e5)];
const yyyymm = (m) => Math.floor(m / 12) * 100 + (m % 12) + 1;
/**
 * @param {{ lon: number, lat: number, n: number }[]} spots one per place and pack; the same point can come twice
 * @param {(group: any[]) => any} card what a pile says, from its spots
 */
function answer(spots, card) {
	const inBox = (box) => {
		const [w, s, e, n] = wide(box), piles = new Map();
		for (const p of spots) if (p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n) {
			const key = p.lon * 1e8 + p.lat, pile = piles.get(key);
			if (pile) pile.push(p); else piles.set(key, [p]);
		}
		return [...piles.values()];
	};
	const cells = ([dx, dy], box) => {
		const [w, s, e, n] = box ? wide(box) : [-Infinity, -Infinity, Infinity, Infinity], out = new Map();
		for (const p of spots) if (p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n) {
			const key = Math.floor(p.lon / dx) * 1e8 + Math.floor(p.lat / dy);
			let c = out.get(key);
			if (!c) out.set(key, (c = { n: 0, x: 0, y: 0 }));
			c.n += p.n; c.x += p.n * p.lon; c.y += p.n * p.lat;
		}
		return [...out.values()];
	};
	const sum = (group) => group.reduce((n, p) => n + p.n, 0);
	return {
		total: spots.reduce((n, p) => n + p.n, 0),
		/** Circles: the count in each grid cell in a box, at the middle of its records. */
		grid: (size, box) => cells(size, box).map((c) => ({ n: c.n, lon: c.x / c.n / 1e5, lat: c.y / c.n / 1e5 })),
		/** The biggest cell anywhere, so circles keep their size while the map moves. */
		gridMax: (size) => cells(size).reduce((m, c) => Math.max(m, c.n), 0),
		/** How many piles a box has, and how many chips they would draw. */
		chips: (box, cap) => { const piles = inBox(box).map(sum); return { points: piles.length, chips: piles.reduce((n, t) => n + Math.min(t, cap), 0) }; },
		/** One row per pile in a box. */
		points: (box) => inBox(box).map((group) => ({ lat: group[0].lat / 1e5, lon: group[0].lon / 1e5, n: sum(group), ...card(group) }))
	};
}

/**
 * Parking complaints or summonses.
 * @param {(kind: string[]) => boolean} okKind @param {(rows: { kind: string[], n: number, addr: string }[]) => any} words a pile's lists
 * @param {() => any[]} extras the packs' addresses, when they are here
 */
export function layerAnswer(packs, p, okKind, words, extras = () => []) {
	const spots = [];
	packs.forEach((pack, k) => {
		const { n, lon, lat, month, kind, count } = pack.columns;
		const base = monthNumber(pack.meta.from), from = monthNumber(p.startDate) - base, to = monthNumber(p.endDate) - base;
		const okPlace = placeTest(pack, p, 1e5), ok = pack.meta.kinds.map(okKind);
		for (let i = 0, end = 0; i < n.length; i++) {
			const start = end;
			end += n[i];
			if (!okPlace(i)) continue;
			const mine = [];
			for (let r = start; r < end; r++) if (month[r] >= from && month[r] <= to && ok[kind[r]]) mine.push(r);
			if (mine.length) spots.push({ lon: lon[i], lat: lat[i], n: mine.reduce((a, r) => a + count[r], 0),
				rows: () => mine.map((r) => ({ kind: pack.meta.kinds[kind[r]], n: count[r], month: base + month[r], addr: extras()[k]?.meta.addrs[extras()[k].columns.addr[r]] ?? '' })) });
		}
	});
	return answer(spots, (group) => {
		const rows = group.flatMap((g) => g.rows()).sort((a, b) => a.month - b.month);
		return { first: yyyymm(rows[0].month), last: yyyymm(rows[rows.length - 1].month), ...words(rows) };
	});
}

/** Degrees x 10,000,000 to x 100,000. Through degrees, halves away from 0: the old SQL's own rounding, to the last bit. */
const round5 = (v) => Math.sign(v) * Math.round(Math.abs(v / 1e7) * 1e5);

/** The injury disks: the people in the crashes the map counts, by the person type buttons that are on. */
export function injuryAnswer(packs, p) {
	const on = groupsOn(p.filterType), spots = [];
	// order of a crash's counts: persons, pedestrian, cyclist, motorist, each injured then killed (crashes.js HARM)
	const at = { ped_i: 2, ped_k: 3, cyc_i: 4, cyc_k: 5, mot_i: 6, mot_k: 7 };
	const people = (h) => GROUP_ORDER.map((g) => (!on.includes(g) ? 0 : g === 'unk_i' ? Math.max(0, h[0] - h[2] - h[4] - h[6]) : g === 'unk_k' ? Math.max(0, h[1] - h[3] - h[5] - h[7]) : h[at[g]]));
	for (const pack of packs) {
		const counts = pack.meta.harms.map(people), sums = counts.map((c) => c.reduce((a, b) => a + b, 0));
		const { lon, lat, month, harm } = pack.columns, off = new Set(pack.columns.off), base = monthNumber(pack.meta.from);
		let last = -1, spot = null;
		scan(pack, p, (i, r) => {
			const n = sums[harm[r]];
			if (!n || off.has(i)) return;
			if (i !== last) spots.push((spot = { lon: round5(lon[i]), lat: round5(lat[i]), n: 0, crashes: 0, first: Infinity, last: 0, groups: GROUP_ORDER.map(() => 0) }));
			last = i;
			spot.n += n; spot.crashes++;
			spot.first = Math.min(spot.first, base + month[r]); spot.last = Math.max(spot.last, base + month[r]);
			counts[harm[r]].forEach((c, g) => (spot.groups[g] += c));
		});
	}
	return answer(spots, (group) => ({
		crashes: group.reduce((n, s) => n + s.crashes, 0), first: yyyymm(Math.min(...group.map((s) => s.first))), last: yyyymm(Math.max(...group.map((s) => s.last))),
		...Object.fromEntries(GROUP_ORDER.map((g, k) => [g, group.reduce((n, s) => n + s.groups[k], 0)]))
	}));
}
