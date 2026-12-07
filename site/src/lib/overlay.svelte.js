// One map overlay drawn under the crash dots: illegal parking (#36) or traffic summonses (#84).
// It was the parking controller in +page.svelte; it moved here so both layers share it, and so
// both can be on at once (Noel, 2026-12-06: "stack them all"). How it draws and why (grid, stacks,
// dense, 3D discs) is in parking.js, whose thresholds both layers use.
//
// When both are on, the two piles at one spot stand side by side, SIDE_PX apart on screen
// (parking left, summons right), and each keeps its own shape and color (parking: round blue
// chips; summons: square marine chips). Offsetting the piles was picked over one pile colored by
// layer: a pile mixing two sources would read as one count, and its height would be the sum of
// two different things; side by side, each pile is its own count, and a spot with only one kind
// shows only one pile. Grid circles are offset the same way.
import * as maplibregl from 'maplibre-gl';
import * as P from './parking.js';
import * as PL from './piles.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
/** Screen pixels each pile moves sideways when both overlays are on: a chip is 7 px wide, so the
 * two piles sit 2 px apart. */
export const SIDE_PX = 4.5;


/** A square chip image for a symbol layer: `fill` with a 1.5 px `edge`, `px` CSS pixels wide. */
function squareImage(fill, edge, px = 7, ratio = 2) {
	const n = Math.round(px * ratio);
	const data = new Uint8Array(n * n * 4);
	const rgb = (h) => h.match(/\w\w/g).map((x) => parseInt(x, 16));
	const f = rgb(fill), e = rgb(edge), w = Math.round(0.75 * ratio);
	for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
		const c = x < w || y < w || x >= n - w || y >= n - w ? e : f;
		data.set([...c, 255], (y * n + x) * 4);
	}
	return { width: n, height: n, data, ratio };
}

/**
 * @param {{ key: string, table: string, folder: string, label: string, shape: 'circle' | 'square',
 *   side: -1 | 1, color: string, edge: string, disc: string, circleEdge: string,
 *   where: (p: any, off: string[]) => string, types: (meta: any) => string[],
 *   pointsSQL: (where: string, box: number[][]) => string, line: (o: any) => string,
 *   popup: (r: any) => string, stats: string, failText: string,
 *   groups?: { order: string[], color: (g: string) => string, rowGroups: (r: any) => Record<string, number> } }} cfg
 * `groups` (the summons layer): chips colored by group. Tilted, every overlay's columns are as tall as
 * their count, on ONE height scale shared by every overlay on (piles.js sharedMax, 2026-12-06).
 * @param {{ map: () => maplibregl.Map, params: () => any, data: string, ready: () => boolean,
 *   onMap: () => boolean, phone: () => boolean, query: (sql: string) => Promise<any[]>,
 *   load: (dataDir: string, table: string, folder: string, months: string[]) => Promise<any>,
 *   custom: (table: string, lngLats: number[][]) => Promise<any>, others: () => any[],
 *   onCard: (r: any) => void, onToggle: () => void }} dep
 */
export function createOverlay(cfg, dep) {
	const s = $state({ on: false, meta: /** @type {any} */ (null), off: /** @type {string[]} */ ([]), line: '', busy: false });
	const id = (x) => `${cfg.key}-${x}`;
	const STACKS = Array.from({ length: P.STACK_CAP }, (_, i) => id(`stack-${i}`));
	const THREE_D = [id('discs'), id('col-label')];
	const LAYERS = [id('circles'), id('circles-label'), ...STACKS, id('stack-label'), ...THREE_D];
	let mode = 'grid', seq = 0, view = 'flat', discZoom = -1, dx = 0, usedMax = -1;
	let last = { key: '', zb: -1, box: /** @type {number[][] | null} */ (null), mode: '' };
	let cache = { key: '', total: 0, gridMax: /** @type {Record<number, number>} */ ({}) };
	let rows = /** @type {any[]} */ ([]);
	const stats = /** @type {any} */ ({});
	const set = (src, fc) => /** @type {maplibregl.GeoJSONSource} */ (dep.map().getSource(id(src))).setData(/** @type {any} */ (fc));

	/** Add the sources and layers, under `before` (the crash dots). */
	function addLayers(before, font) {
		const map = dep.map();
		for (const x of ['circles', 'chips', 'points', 'discs']) map.addSource(id(x), { type: 'geojson', data: /** @type {any} */ (EMPTY) });
		map.addLayer({ id: id('circles'), type: 'circle', source: id('circles'), layout: { visibility: 'none' },
			paint: { 'circle-radius': ['get', 'r'], 'circle-color': cfg.color, 'circle-opacity': P.CIRCLE_OPACITY,
				'circle-stroke-color': cfg.circleEdge, 'circle-stroke-width': cfg.shape === 'square' ? 1.5 : 1 } }, before);
		map.addLayer({ id: id('circles-label'), type: 'symbol', source: id('circles'), filter: ['>=', ['get', 'r'], 11],
			layout: { visibility: 'none', 'text-field': ['number-format', ['get', 'n'], { locale: 'en-US' }], 'text-font': font, 'text-size': 11,
				'text-allow-overlap': false },
			paint: { 'text-color': '#fff', 'text-halo-color': cfg.circleEdge, 'text-halo-width': 1.4 } });
		const G = cfg.groups;
		// every group the layer may ever pile (the injury disks switch between crash and people groups)
		const ALL = G ? (G.all ?? G.order) : [];
		if (cfg.shape === 'square') {
			if (G) for (const g of ALL) map.addImage(id(`square-${g}`), squareImage(G.color(g), cfg.edge), { pixelRatio: 2 });
			else map.addImage(id('square'), squareImage(cfg.color, cfg.edge), { pixelRatio: 2 });
		}
		// 'disk': round chips drawn as images, so a rim can be dashed (piles.js diskImage; MapLibre's
		// circle stroke cannot). Drawn at 4 device px per CSS px, sharp on a 3x phone screen.
		if (cfg.shape === 'disk') for (const g of ALL) {
			const st = G.chip(g);
			map.addImage(id(`square-${g}`), PL.diskImage(st.fill, st.edge, { r: st.r, edgePx: st.edgePx, dashes: st.dashes, ratio: 4 }), { pixelRatio: 4 });
		}
		const icon = G ? ['concat', id('square-'), ['get', 'g']] : id('square');
		const iconChips = cfg.shape !== 'circle';
		/** @type {any} */
		const byGroup = (fn, other) => ['match', ['get', 'g'], ...ALL.flatMap((g) => [g, fn(g)]), other];
		// a group's own rim color (the injury disks: deaths get a red rim), or one rim for every group
		const rimColor = G?.edge ? byGroup(G.edge, cfg.edge) : cfg.edge;
		/** @type {any} */
		const discColor = G ? ['case', ['has', 'rim'], rimColor, byGroup(G.color, cfg.disc)] : ['case', ['has', 'rim'], cfg.circleEdge, cfg.disc];
		STACKS.forEach((lid, i) => map.addLayer(iconChips
			? { id: lid, type: 'symbol', source: id('chips'), filter: ['==', ['get', 'i'], i],
				layout: { visibility: 'none', 'icon-image': /** @type {any} */ (icon), 'icon-allow-overlap': true, 'icon-ignore-placement': true },
				paint: { 'icon-translate': [0, -i * P.STACK_STEP_PX], 'icon-translate-anchor': 'viewport' } }
			: { id: lid, type: 'circle', source: id('chips'), filter: ['==', ['get', 'i'], i], layout: { visibility: 'none' },
				paint: { 'circle-radius': P.CHIP_RADIUS, 'circle-color': G ? /** @type {any} */ (byGroup(G.color, cfg.color)) : cfg.color,
					'circle-stroke-color': /** @type {any} */ (rimColor),
					'circle-stroke-width': 0.75,
					'circle-translate': [0, -i * P.STACK_STEP_PX], 'circle-translate-anchor': 'viewport' } }, before));
		map.addLayer({ id: id('stack-label'), type: 'symbol', source: id('points'), filter: ['>', ['get', 'n'], P.STACK_CAP],
			layout: { visibility: 'none', 'text-field': ['number-format', ['get', 'n'], { locale: 'en-US' }], 'text-font': font, 'text-size': 11,
				'text-allow-overlap': true, 'text-ignore-placement': true },
			paint: { 'text-color': cfg.circleEdge, 'text-halo-color': '#fff', 'text-halo-width': 1.5,
				'text-translate': [0, -(P.STACK_CAP * P.STACK_STEP_PX + 8)], 'text-translate-anchor': 'viewport' } });
		map.addLayer({ id: id('discs'), type: 'fill-extrusion', source: id('discs'), layout: { visibility: 'none' },
			paint: { 'fill-extrusion-color': discColor, 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'],
				'fill-extrusion-opacity': 1 } }, before);
		map.addLayer({ id: id('col-label'), type: 'symbol', source: id('points'), filter: ['>', ['get', 'n'], P.STACK_CAP],
			layout: { visibility: 'none', 'text-field': ['number-format', ['get', 'n'], { locale: 'en-US' }], 'text-font': font, 'text-size': 11,
				'text-allow-overlap': true, 'text-ignore-placement': true, 'symbol-height-offset': ['coalesce', ['get', 'top'], 0] },
			paint: { 'text-color': cfg.circleEdge, 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
		for (const l of [id('circles'), ...STACKS, id('discs')]) {
			map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
			map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
		}
		map.on('moveend', () => refresh(false));
		// Tilt (#36): pitch fires all through a tilt, so the chips stand up as soon as it passes
		// P.TILT_ON; zoomend resizes the discs.
		map.on('pitch', tilt);
		map.on('zoomend', tilt);
	}

	/** Move the piles sideways when another overlay is on, back to the middle when alone. */
	function placeSide() {
		const map = dep.map();
		const want = PL.sideOffset(SIDE_PX, cfg.side, [cfg.side, ...dep.others().filter((o) => o.s.on).map((o) => o.cfg.side)]);
		if (want === dx) return false;
		dx = want;
		map.setPaintProperty(id('circles'), 'circle-translate', [dx * 2, 0]);
		map.setPaintProperty(id('circles-label'), 'text-translate', [dx * 2, 0]);
		STACKS.forEach((lid, i) => map.setPaintProperty(lid, cfg.shape !== 'circle' ? 'icon-translate' : 'circle-translate', [dx, -i * P.STACK_STEP_PX]));
		map.setPaintProperty(id('stack-label'), 'text-translate', [dx * 3, -(P.STACK_CAP * P.STACK_STEP_PX + 8)]);
		map.setPaintProperty(id('col-label'), 'text-translate', [dx * 3, 0]);
		return true;
	}

	async function toggle() {
		const map = dep.map();
		s.on = !s.on;
		for (const l of LAYERS) map.setLayoutProperty(l, 'visibility', 'none');
		dep.onCard(null);
		if (s.on) {
			if (!s.meta) {
				try { s.meta = cfg.meta ? cfg.meta() : await (await fetch(`${dep.data}${cfg.folder}/meta.json`)).json(); }
				catch { s.line = cfg.failText; return; }
			}
			placeSide();
			refresh(true);
		}
		for (const o of dep.others()) if (o.s.on && o.placeSide()) o.refresh(true);
		rescaleOthers();
		dep.onToggle();
	}

	/** t: 'all', 'none', a list of types to keep on ({ only: [...] }), or one type to flip. */
	function setType(t) {
		const all = cfg.types(s.meta);
		s.off = t === 'all' ? [] : t === 'none' ? all : t?.only ? all.filter((x) => !t.only.includes(x))
			: s.off.includes(t) ? s.off.filter((x) => x !== t) : [...s.off, t];
		refresh(true);
	}

	/** Redraw. force: the filters changed; otherwise the map moved. */
	async function refresh(force = false) {
		if (!s.on || !s.meta || !dep.ready() || !dep.onMap()) return;
		const map = dep.map();
		const my = ++seq;
		const p = dep.params();
		const months = P.monthsToLoad(p.startDate, p.endDate, s.meta.months.map((m) => m.month));
		const t0 = performance.now();
		if (months.length) {
			s.busy = true;
			await dep.load(dep.data, cfg.table, cfg.folder, months);
			if (p.geo === 'custom' && p.lngLats.length) await dep.custom(cfg.table, p.lngLats);
			s.busy = false;
		}
		if (my !== seq) return;
		stats.load_ms = Math.round(performance.now() - t0);
		stats.months = months.length;
		stats.bytes = s.meta.months.filter((m) => months.includes(m.month)).reduce((a, m) => a + m.bytes, 0);
		const where = cfg.where(p, $state.snapshot(s.off));
		const zoom = map.getZoom();
		const areaPicked = p.geo === 'custom' ? p.lngLats.length > 2 : p.geo !== 'citywide' && !!p.identifier;
		const b = map.getBounds();
		const viewBox = [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]];
		const zb = Math.floor(zoom);
		const key = `${where}|${months.join()}|${areaPicked}`;
		if (!force && key === last.key && zb === last.zb && last.box && P.boxInside(viewBox, last.box)) return;
		const t1 = performance.now();
		const lineArgs = { firstMonth: s.meta.first_month, lastMonth: s.meta.last_month, startDate: p.startDate, endDate: p.endDate, capNote: P.STACK_CAP };
		if (!months.length) {
			for (const x of ['circles', 'chips', 'points', 'discs']) set(x, EMPTY);
			s.line = cfg.line({ mode: 'grid', total: 0, shown: 0, ...lineArgs });
			last = { key, zb, box: null, mode: '' };
			return;
		}
		if (cache.key !== key) {
			const [t] = await dep.query(P.totalSQL(where, cfg.table));
			cache = { key, total: t.n, gridMax: {} };
		}
		const box = P.padBox(viewBox);
		let chips = null, shown = 0;
		if (P.needsChipCount(zoom, areaPicked)) {
			const [c] = await dep.query(P.chipCountSQL(where, box, P.STACK_CAP, cfg.table));
			chips = c.chips; shown = c.points;
		}
		const m = P.chooseMode({ zoom, areaPicked, chips });
		let fc, drawn = 0;
		if (m !== 'stacks') {
			const size = P.cellSize(zoom);
			if (cache.gridMax[zb] == null) cache.gridMax[zb] = (await dep.query(P.gridMaxSQL(where, size, cfg.table)))[0].max ?? 0;
			fc = P.gridFeatures(await dep.query(P.gridSQL(where, size, box, cfg.table)), cache.gridMax[zb]);
			drawn = fc.features.length;
		} else {
			const r = await dep.query(cfg.pointsSQL(where, box));
			if (cfg.groups) for (const x of r) x.g = cfg.groups.rowGroups(x);
			rows = r;
			fc = P.pointFeatures(r);
		}
		if (my !== seq) return;
		stats.query_ms = Math.round(performance.now() - t1);
		const t2 = performance.now();
		mode = m; // before drawStacks: the shared 3D scale counts this overlay's piles only in 'stacks'
		if (m === 'stacks') {
			set('points', fc); set('circles', EMPTY);
			drawn = drawStacks();
		} else {
			set('circles', fc); set('chips', EMPTY); set('discs', EMPTY); set('points', EMPTY);
		}
		show();
		rescaleOthers();
		last = { key, zb, box, mode: m };
		map.once('idle', () => { stats.draw_ms = Math.round(performance.now() - t2); });
		Object.assign(stats, { box: box.map((c) => c.map((v) => Math.round(v * 1e5) / 1e5)), where, mode: m, view, drawn, total: cache.total, zoom: Math.round(zoom * 100) / 100, pitch: Math.round(map.getPitch()), side: dx });
		/** @type {any} */ (window)[cfg.stats] = stats;
		s.line = cfg.line({ mode: m, total: cache.total, shown, ...lineArgs });
	}

	/** The layers for what is drawn now: circles, flat stacks, or 3D stacks on a tilted map. */
	function show() {
		const on = mode !== 'stacks' ? [id('circles'), id('circles-label')]
			: view === '3d' ? THREE_D : [...STACKS, id('stack-label')];
		for (const l of LAYERS) dep.map().setLayoutProperty(l, 'visibility', s.on && on.includes(l) ? 'visible' : 'none');
	}

	/** Draw the spots in `rows` as stacks: flat chips, or 3D discs (square columns for a square
	 * layer) sized for this zoom when tilted. Returns how many chips or discs. */
	function drawStacks() {
		const map = dep.map();
		view = P.chipView(map.getPitch(), view);
		const G = cfg.groups;
		// for checking what is drawn against the data (window[cfg.stats]): piles, summonses, flat chips due
		Object.assign(stats, { piles: rows.length, summed: rows.reduce((a, r) => a + r.n, 0), chips_due: rows.reduce((a, r) => a + Math.min(r.n, P.STACK_CAP), 0) });
		if (view === '3d') {
			const zoom = map.getZoom();
			// the tallest column in view: BikeStat's 300 px, less on a short (phone) map
			// the map you can see: on a phone the header and stats bar sit over the canvas, and a
			// sideways phone's column label went under the header (2026-12-06), so measure past them
			const maxPx = Math.min(PL.MAX_COLUMN_PX, Math.round((dep.visibleHeight?.() ?? map.getCanvas().clientHeight) * 0.4));
			// ONE height scale for every overlay on (Noel, 2026-12-06): the tallest pile across all of
			// them sets the meters per item. Parking has no groups: one group, '_', its whole count.
			const maxN = sharedMax();
			const order = G ? G.order : ['_'];
			const rws = G ? rows : rows.map((r) => ({ ...r, g: { _: r.n } }));
			const c = PL.stackColumns(rws, zoom, { order, maxPx, sides: cfg.shape === 'square' ? 4 : P.DISC_SIDES, dxPx: dx * 1.6, maxN, dash: G?.dash ?? 0 });
			set('discs', c.fc); set('chips', EMPTY); set('points', PL.labelFeatures(rows, c.tops));
			Object.assign(stats, { rims: c.fc.features.filter((f) => f.properties.rim).length, dashed: G?.dash ?? 0, scaled: c.scaled, shared_max: maxN, unit_px: Math.round((c.unit / P.metersPerPixel(zoom)) * 100) / 100 });
			discZoom = zoom;
			usedMax = maxN;
			return c.fc.features.length;
		}
		usedMax = -1;
		if (G) {
			const chips = PL.stackChips(rows, G.order);
			set('chips', chips); set('discs', EMPTY); set('points', PL.labelFeatures(rows));
			discZoom = -1;
			return chips.features.length;
		}
		const chips = P.stackChips(rows);
		set('chips', chips); set('discs', EMPTY);
		discZoom = -1;
		return chips.features.length;
	}

	/** This overlay's piles, for the shared 3D height scale: none while off or drawn as circles. */
	const pileRows = () => (s.on && mode === 'stacks' ? rows : []);
	/** The tallest pile across this overlay and every other one on (piles.js sharedMax). */
	const sharedMax = () => PL.sharedMax([pileRows(), ...dep.others().map((o) => o.pileRows())]);
	/** Another overlay's piles changed: redraw these 3D columns if the shared scale moved. No query. */
	function rescale() {
		if (!s.on || mode !== 'stacks' || view !== '3d' || sharedMax() === usedMax) return;
		stats.drawn = drawStacks();
	}
	function rescaleOthers() {
		for (const o of dep.others()) o.rescale();
	}

	/** The map tilted or zoomed: stand the chips up, lay them down, or resize the discs. No query. */
	function tilt() {
		const map = dep.map();
		if (!s.on || mode !== 'stacks') { view = P.chipView(map.getPitch(), view); return; }
		const v = P.chipView(map.getPitch(), view);
		const resize = v === '3d' && Math.abs(map.getZoom() - discZoom) >= P.DISC_REBUILD_ZOOM;
		if (v === view && !resize) return;
		view = v;
		stats.view = v;
		stats.drawn = drawStacks();
		show();
	}

	/** The feature of this layer under a tap, if any (a phone's finger gets a wider box). */
	function hitAt(e) {
		if (!s.on) return null;
		const pad = dep.phone() ? 12 : 4;
		const box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
		const layers = mode !== 'stacks' ? [id('circles')] : view === '3d' ? [id('discs')] : STACKS;
		return dep.map().queryRenderedFeatures(/** @type {any} */ (box), { layers })[0] ?? null;
	}

	/** How far (screen px, sideways) a tap is from the middle of this layer's pile under it, or
	 * Infinity. Side-by-side piles are 9 px apart, inside a finger's box, so the page opens the
	 * nearest one rather than whichever layer it asks first (injury disks demo, 2026-12-06). */
	function distance(e) {
		const hit = hitAt(e);
		if (!hit) return Infinity;
		const r = mode === 'stacks' ? rows[hit.properties.k] : null;
		const [lon, lat] = r ? [r.lon, r.lat] : /** @type {any} */ (hit.geometry).coordinates;
		const x = dep.map().project([lon, lat]).x + (mode !== 'stacks' ? dx * 2 : view === '3d' ? dx * 1.6 : dx);
		return Math.abs(x - e.point.x);
	}

	/** A tap: a circle zooms in, a pile opens its card. Returns true if it hit this layer. */
	function click(e) {
		const map = dep.map();
		const hit = hitAt(e);
		if (!hit) return false;
		if (mode !== 'stacks') {
			const [lon, lat] = /** @type {any} */ (hit.geometry).coordinates;
			map.easeTo({ center: [lon, lat], zoom: Math.min(Math.max(map.getZoom() + 2, P.CHIP_ZOOM), 19) });
			return true;
		}
		const r = rows[hit.properties.k];
		if (!r) return false;
		if (dep.phone()) dep.onCard(r);
		else new maplibregl.Popup({ maxWidth: '260px', className: 'crash-pop' }).setLngLat([r.lon, r.lat]).setHTML(cfg.popup(r)).addTo(map);
		return true;
	}

	return { s, cfg, addLayers, toggle, setType, refresh, click, distance, placeSide, pileRows, rescale, layers: LAYERS };
}
