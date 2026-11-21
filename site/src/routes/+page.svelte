<script>
	import { onMount } from 'svelte';
	import * as maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	// MapLibre 6 runs its worker as a separate module; same fix as SLAM-v2's map page.
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { asset } from '$app/paths';
	import { connect, query, loadYears, yearsBetween, loadParking } from '#lib/db.js';
	import * as P from '#lib/parking.js';
	import * as S from '#lib/sql.js';
	import Filters from '#lib/Filters.svelte';
	import Stats from '#lib/Stats.svelte';
	import StatsBar from '#lib/StatsBar.svelte';
	import NavExtras from '#lib/NavExtras.svelte';
	import { areaLabel } from '#lib/areas.js';
	import Modal from '#lib/Modal.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import ChartView from '#lib/chart/ChartView.svelte';
	import Trend from '#lib/chart/Trend.svelte';
	import Rank from '#lib/chart/Rank.svelte';
	import { ix } from '#lib/ixstate.svelte.js';
	import { boardId, boardPoints, boardRows, loadBoardIx } from '#lib/boardix.js';
	import Compare from '#lib/chart/Compare.svelte';
	import Vehicle from '#lib/chart/Vehicle.svelte';
	import { addMonths, monthsBetween, GEO_LABELS } from '#lib/chart/data.js';
	import { setCustomArea, setParkingCustomArea } from '#lib/custom.js';

	maplibregl.setWorkerUrl(workerUrl);

	// Same colors and size steps as nyc-crash-mapper/src/constants/cartocss.js
	const FATALITY = '#f03b20';
	const INJURY = '#fd8d3c';
	const NONE = '#fecc5c';
	const VIEWS = [
		['map', 'Map', true], ['trend', 'Trend', true], ['vehicle', 'Vehicle', true],
		['compare', 'Compare', true], ['rank', 'Rank', true]
	];
	const CHART_VIEWS = ['trend', 'vehicle', 'compare', 'rank'];

	// Chart views' own state (nyc-crash-mapper-chart-view src/common/reduxHydrateState.js defaults):
	// City Council, Citywide reference, injuries on and fatalities off, every vehicle on,
	// Period A = the past year, Period B = the year before. Same URL keys as vis.crashmapper.org.
	const thisMonth = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
	let c = $state({
		view: 'trend', geo: 'city_council', primary: '', secondary: '', pendingId: '', reference: 'citywide', lngLats: /** @type {number[][]} */ ([]),
		p1start: addMonths(thisMonth, -12), p1end: thisMonth, p2start: addMonths(thisMonth, -24), p2end: addMonths(thisMonth, -12),
		trendAggMonths: 1,
		// unknown: NYPD's people of no stated type, counted like the map does (#74)
		filterType: { injury: { cyclist: true, motorist: true, pedestrian: true, unknown: true }, fatality: { cyclist: false, motorist: false, pedestrian: false, unknown: false }, noInjuryFatality: false },
		filterVehicle: { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true }
	});
	// Our own link keys for Unknown; vis.crashmapper.org had none.
	const UNKNOWN_KEYS = [['uinj', 'injury'], ['ufat', 'fatality']];
	/** The map counts Unknown people for a harm when all three types of it are on (sql.js typeWhere). */
	const unknownLikeMap = (ft, g) => ft[g].cyclist && ft[g].motorist && ft[g].pedestrian;
	const CHART_GEOS = GEO_LABELS.map(([k]) => k);
	const REFS = ['citywide', 'custom', 'manhattan', 'bronx', 'queens', 'brooklyn', 'staten island'];

	/** Read vis.crashmapper.org's keys (query string or our hash) into the chart state. */
	function readChart(q) {
		const bool = (k) => (q.get(k) === 'true' ? true : q.get(k) === 'false' ? false : undefined);
		const ym = (k) => (/^\d{4}-\d{2}$/.test(q.get(k) ?? '') ? q.get(k) : '');
		if (CHART_VIEWS.includes(q.get('view') ?? '')) c.view = q.get('view');
		if (CHART_GEOS.includes(q.get('geo') ?? '')) c.geo = q.get('geo');
		if (REFS.includes(q.get('reference') ?? '')) c.reference = q.get('reference');
		for (const k of ['primary', 'secondary']) if (q.get(k)) c[k] = q.get(k);
		for (const k of ['p1start', 'p1end', 'p2start', 'p2end']) if (ym(k)) c[k] = ym(k);
		if (+q.get('trendAggMonths')) c.trendAggMonths = +q.get('trendAggMonths');
		try { const ll = JSON.parse(decodeURIComponent(q.get('lngLats') ?? '[]')); if (Array.isArray(ll) && ll.length > 2) c.lngLats = ll; } catch {}
		if (TYPE_KEYS.every(([k]) => bool(k) !== undefined)) for (const [k, g, t] of TYPE_KEYS) c.filterType[g][t] = bool(k);
		// A link without uinj/ufat (an older one, or vis.crashmapper.org's) counts Unknown as the map would.
		for (const [k, g] of UNKNOWN_KEYS) c.filterType[g].unknown = bool(k) ?? unknownLikeMap(c.filterType, g);
		for (const v of VEH_KEYS) if (bool(`v${v}`) !== undefined) c.filterVehicle[v] = bool(`v${v}`);
	}
	function writeChart() {
		const q = new URLSearchParams({ view: c.view, geo: c.geo, reference: c.reference, p1start: c.p1start, p1end: c.p1end,
			p2start: c.p2start, p2end: c.p2end, trendAggMonths: String(c.trendAggMonths) });
		if (c.primary) q.set('primary', c.primary);
		if (c.secondary) q.set('secondary', c.secondary);
		if (c.lngLats.length) q.set('lngLats', encodeURIComponent(JSON.stringify(c.lngLats)));
		for (const [k, g, t] of TYPE_KEYS) q.set(k, String(c.filterType[g][t]));
		for (const [k, g] of UNKNOWN_KEYS) q.set(k, String(c.filterType[g].unknown));
		for (const v of VEH_KEYS) q.set(`v${v}`, String(c.filterVehicle[v]));
		history.replaceState(null, '', `${location.pathname}#/?${q}`);
	}
	const LOGO = asset('/img/chekpeds-logo.png');
	const DATA = asset('/data/');
	let modal = $state(''); // about, help, disclaimer, copyright, share-url, share-fb, share-tw
	const openModal = (t) => { modal = t; menuOpen = false; };
	// [About this list] under Intersection (#65): Help, scrolled to the entry on the 500.
	const helpIx = () => { openModal('help'); setTimeout(() => document.getElementById('help-intersections')?.scrollIntoView(), 50); };

	let f = $state({
		startDate: '', endDate: '', geo: 'citywide', identifier: '', lngLats: /** @type {number[][]} */ ([]),
		// Defaults as crashmapper.org (src/constants/api.js makeDefaultState): every injury and
		// fatality type on, every vehicle on. Clicking a button turns that type off.
		filterType: {
			injury: { cyclist: true, motorist: true, pedestrian: true },
			fatality: { cyclist: true, motorist: true, pedestrian: true },
			noInjuryFatality: false
		},
		filterVehicle: { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true }
	});

	// Stateful URLs, same keys as crashmapper.org (App.js updateQueryParams), in the hash:
	// #/?lat=&lng=&zoom=&startDate=YYYY-MM&endDate=&geo=&identifier=&cinj=true&...
	// So a link copied from the old site opens the same view here.
	const TYPE_KEYS = [['cinj', 'injury', 'cyclist'], ['minj', 'injury', 'motorist'], ['pinj', 'injury', 'pedestrian'],
		['cfat', 'fatality', 'cyclist'], ['mfat', 'fatality', 'motorist'], ['pfat', 'fatality', 'pedestrian']];
	const VEH_KEYS = ['car', 'truck', 'motorcycle', 'bicycle', 'suv', 'busvan', 'scooter', 'other'];

	function readHash() {
		const q = new URLSearchParams(location.hash.replace(/^#\/?\??/, ''));
		const bool = (k) => (q.get(k) === 'true' ? true : q.get(k) === 'false' ? false : undefined);
		for (const [k, g, t] of TYPE_KEYS) if (bool(k) !== undefined) f.filterType[g][t] = bool(k);
		if (bool('noInjFat') !== undefined) f.filterType.noInjuryFatality = bool('noInjFat');
		for (const v of VEH_KEYS) if (bool(`v${v}`) !== undefined) f.filterVehicle[v] = bool(`v${v}`);
		const parking0 = bool('parking') === true;
		const m = (k) => (/^\d{4}-\d{2}$/.test(q.get(k) ?? '') ? q.get(k) : '');
		const view0 = q.get('view') ?? new URLSearchParams(location.search).get('view');
		if (view0 && CHART_VIEWS.includes(view0)) {
			// a chart view link: ours (in the hash), or vis.crashmapper.org's (?view=... in the query string).
			// Read the one the view came from, so a tag such as ?utm_source=... cannot replace the hash (#52).
			readChart(q.get('view') ? q : new URLSearchParams(location.search));
			view = view0;
		}
		let id = q.get('identifier') ?? '';
		if (q.get('geo') !== 'intersection') { // intersection keys are "BOROUGH, NAME|id"; keep them whole
			if (id.includes(',')) id = id.split(',')[1].trim(); // chart view links: "Manhattan, 101"
			const num = id.match(/(\d+)$/);
			if (num) id = num[1];
		}
		let lngLats = [];
		try { lngLats = JSON.parse(decodeURIComponent(q.get('lngLats') ?? '[]')); } catch {}
		if (Array.isArray(lngLats) && lngLats.length > 2) f.lngLats = lngLats;
		const lat = +q.get('lat'), lng = +q.get('lng'), zoom = +q.get('zoom');
		// a tilted or turned map keeps its tilt and turn in the link (#36: 3D chips)
		const pitch = Math.min(Math.max(+q.get('pitch') || 0, 0), 60), bearing = +q.get('bearing') || 0;
		return { start: m('startDate'), end: m('endDate'), geo: q.get('geo') ?? 'citywide', id,
			center: lat && lng ? [lng, lat] : null, zoom: zoom || null, pitch, bearing, parking: parking0 };
	}

	function writeHash() {
		if (!ready) return;
		if (view !== 'map') return writeChart();
		const c = map.getCenter();
		const q = new URLSearchParams({ lat: c.lat.toFixed(5), lng: c.lng.toFixed(5), zoom: String(Math.round(map.getZoom())),
			startDate: f.startDate, endDate: f.endDate, geo: f.geo, identifier: f.identifier ?? '',
			noInjFat: String(f.filterType.noInjuryFatality) });
		if (f.geo === 'custom' && f.lngLats.length) q.set('lngLats', encodeURIComponent(JSON.stringify(f.lngLats)));
		for (const [k, g, t] of TYPE_KEYS) q.set(k, String(f.filterType[g][t]));
		for (const v of VEH_KEYS) q.set(`v${v}`, String(f.filterVehicle[v]));
		if (pk.on) q.set('parking', 'true'); // #36
		// tilt and turn only when used, so a flat map's link stays as it was
		if (Math.round(map.getPitch())) q.set('pitch', String(Math.round(map.getPitch())));
		if (Math.round(map.getBearing())) q.set('bearing', String(Math.round(map.getBearing())));
		if (view !== 'map') q.set('view', view);
		history.replaceState(null, '', `#/?${q}`);
	}
	let status = $state('Loading crashes…');
	let minMonth = $state(''), maxMonth = $state(''), maxDate = $state('');
	let identifiers = $state(/** @type {{ id: string, label: string }[]} */ ([]));
	let stats = $state(/** @type {any} */ (null));
	let factors = $state(/** @type {any[]} */ ([]));
	let picked = $state(/** @type {any} */ (null));
	let crash = $state(/** @type {any[] | null} */ (null)); // tapped spot: every crash group there, phone card
	let view = $state('map');
	let drawing = $state(false);
	let draft = /** @type {number[][]} */ ([]);
	let ms = $state(0);
	// phone UI
	let phone = $state(false);
	let menuOpen = $state(false);
	let sheetOpen = $state(false);
	let statsOpen = $state(false);

	/** @type {maplibregl.Map} */
	let map;
	let mapEl;
	let ready = false;
	let marker;
	let areaFC = null; // boundary polygons for the current type

	const params = () => $state.snapshot(f);
	const n = (v) => (v ?? 0).toLocaleString();

	const killed = (r) => r.persons_killed > 0 || r.cyclist_killed > 0 || r.pedestrian_killed > 0 || r.motorist_killed > 0;
	const injured = (r) => r.persons_injured > 0 || r.cyclist_injured > 0 || r.pedestrian_injured > 0 || r.motorist_injured > 0;

	async function refresh() {
		if (!ready) return;
		const t0 = performance.now();
		const p = params();
		await loadYears(DATA, yearsBetween(p.startDate, p.endDate));
		if (p.geo === 'custom' && p.lngLats.length) await setCustomArea(p.lngLats);
		const [rows, st, fx] = await Promise.all([query(S.mapSQL(p)), query(S.statsSQL(p)), query(S.factorsSQL(p))]);
		stats = st[0]; factors = fx;
		/** @type {maplibregl.GeoJSONSource} */ (map.getSource('crashes')).setData({
			type: 'FeatureCollection',
			features: rows.map((r) => ({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: [r.longitude, r.latitude] },
				properties: {
					...r,
					color: killed(r) ? FATALITY : injured(r) ? INJURY : NONE,
					// draw order: fatalities on top, then injuries; smaller circles above bigger ones
					rank: (killed(r) ? 3 : injured(r) ? 2 : 1) * 1000 - Math.min(r.total_crashes, 999)
				}
			}))
		});
		ms = Math.round(performance.now() - t0);
		status = `${rows.length.toLocaleString()} locations`;
		writeHash();
		if (pk.on) parkingRefresh(true);
	}

	// ---- Illegal parking (311), #36. Thresholds and why: src/lib/parking.js.
	let pk = $state({ on: false, meta: /** @type {any} */ (null), off: /** @type {string[]} */ ([]), line: '', busy: false });
	let pkCard = $state(/** @type {any} */ (null)); // phone: the tapped spot's reports
	let pkMode = 'grid';
	let pkSeq = 0;
	let pkLast = { key: '', zb: -1, box: /** @type {number[][] | null} */ (null), mode: '' };
	let pkCache = { key: '', total: 0, gridMax: /** @type {Record<number, number>} */ ({}) };
	let pkRows = /** @type {any[]} */ ([]); // the spots drawn as stacks; a chip's `k` is its place here
	const PK_STACKS = Array.from({ length: P.STACK_CAP }, (_, i) => `pk-stack-${i}`);
	// Tilted map: the same stacks as 3D discs (one fill-extrusion layer) with the total above.
	const PK_3D = ['pk-discs', 'pk-col-label'];
	const PK_LAYERS = ['pk-circles', 'pk-circles-label', ...PK_STACKS, 'pk-stack-label', ...PK_3D];
	let pkView = 'flat'; // 'flat' or '3d', from the map's tilt (P.chipView)
	let pkDiscZoom = -1; // the zoom the discs on the map were built for
	const EMPTY = { type: 'FeatureCollection', features: [] };
	const pkSet = (id, fc) => /** @type {maplibregl.GeoJSONSource} */ (map.getSource(id)).setData(/** @type {any} */ (fc));
	// Measured numbers for the PR (load, query and draw times, features drawn), read in the browser.
	const pkStats = /** @type {any} */ ({});

	async function toggleParking() {
		pk.on = !pk.on;
		for (const id of PK_LAYERS) map.setLayoutProperty(id, 'visibility', 'none');
		pkCard = null;
		if (pk.on) {
			if (!pk.meta) {
				try { pk.meta = await (await fetch(`${DATA}parking/meta.json`)).json(); }
				catch { pk.line = 'Illegal parking reports could not load. Try again later.'; return; }
			}
			parkingRefresh(true);
		}
		writeHash();
	}

	function parkingType(t) {
		const all = pk.meta.descriptors.map((d) => d.descriptor);
		pk.off = t === 'all' ? [] : t === 'none' ? all : pk.off.includes(t) ? pk.off.filter((x) => x !== t) : [...pk.off, t];
		parkingRefresh(true);
	}

	/** Redraw the parking layer. force: the filters changed; otherwise the map moved. */
	async function parkingRefresh(force = false) {
		if (!pk.on || !pk.meta || !ready || view !== 'map') return;
		const my = ++pkSeq;
		const p = params();
		const months = P.monthsToLoad(p.startDate, p.endDate, pk.meta.months.map((m) => m.month));
		const t0 = performance.now();
		if (months.length) {
			pk.busy = true;
			await loadParking(DATA, months);
			if (p.geo === 'custom' && p.lngLats.length) await setParkingCustomArea(p.lngLats);
			pk.busy = false;
		}
		if (my !== pkSeq) return;
		pkStats.load_ms = Math.round(performance.now() - t0);
		pkStats.months = months.length;
		pkStats.bytes = pk.meta.months.filter((m) => months.includes(m.month)).reduce((a, m) => a + m.bytes, 0);
		const where = P.parkingWhere(p, $state.snapshot(pk.off));
		const zoom = map.getZoom();
		const areaPicked = p.geo === 'custom' ? p.lngLats.length > 2 : p.geo !== 'citywide' && !!p.identifier;
		const b = map.getBounds();
		const viewBox = [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]];
		const zb = Math.floor(zoom);
		const key = `${where}|${months.join()}|${areaPicked}`;
		// A pan inside what is already drawn needs nothing new.
		if (!force && key === pkLast.key && zb === pkLast.zb && pkLast.box && P.boxInside(viewBox, pkLast.box)) return;
		const t1 = performance.now();
		if (!months.length) {
			for (const id of ['pk-circles', 'pk-chips', 'pk-points']) pkSet(id, EMPTY);
			pk.line = P.statusLine({ mode: 'grid', total: 0, shown: 0, firstMonth: pk.meta.first_month, startDate: p.startDate, endDate: p.endDate });
			pkLast = { key, zb, box: null, mode: '' };
			return;
		}
		if (pkCache.key !== key) {
			const [t] = await query(P.totalSQL(where));
			pkCache = { key, total: t.n, gridMax: {} };
		}
		const box = P.padBox(viewBox);
		let chips = null, shown = 0;
		if (P.needsChipCount(zoom, areaPicked)) {
			const [c] = await query(P.chipCountSQL(where, box));
			chips = c.chips; shown = c.points;
		}
		const mode = P.chooseMode({ zoom, areaPicked, chips });
		let fc, drawn = 0;
		if (mode !== 'stacks') {
			const size = P.cellSize(zoom);
			if (pkCache.gridMax[zb] == null) pkCache.gridMax[zb] = (await query(P.gridMaxSQL(where, size)))[0].max ?? 0;
			fc = P.gridFeatures(await query(P.gridSQL(where, size, box)), pkCache.gridMax[zb]);
			drawn = fc.features.length;
		} else {
			const rows = await query(P.pointsSQL(where, box));
			pkRows = rows;
			fc = P.pointFeatures(rows);
		}
		if (my !== pkSeq) return;
		pkStats.query_ms = Math.round(performance.now() - t1);
		const t2 = performance.now();
		if (mode === 'stacks') {
			pkSet('pk-points', fc); pkSet('pk-circles', EMPTY);
			drawn = pkDrawStacks();
		} else {
			pkSet('pk-circles', fc); pkSet('pk-chips', EMPTY); pkSet('pk-discs', EMPTY); pkSet('pk-points', EMPTY);
		}
		pkMode = mode;
		pkShow();
		pkLast = { key, zb, box, mode };
		map.once('idle', () => { pkStats.draw_ms = Math.round(performance.now() - t2); });
		Object.assign(pkStats, { mode, view: pkView, drawn, total: pkCache.total, zoom: Math.round(zoom * 100) / 100, pitch: Math.round(map.getPitch()) });
		/** @type {any} */ (window).__crashmapperParking = pkStats;
		pk.line = P.statusLine({ mode, total: pkCache.total, shown, firstMonth: pk.meta.first_month, startDate: p.startDate, endDate: p.endDate });
	}

	/** The layers for what is drawn now: circles, flat stacks, or 3D stacks on a tilted map. */
	function pkShow() {
		const on = pkMode !== 'stacks' ? ['pk-circles', 'pk-circles-label']
			: pkView === '3d' ? PK_3D : [...PK_STACKS, 'pk-stack-label'];
		for (const id of PK_LAYERS) map.setLayoutProperty(id, 'visibility', pk.on && on.includes(id) ? 'visible' : 'none');
	}

	/** Draw the spots in pkRows as stacks: flat chips, or 3D discs sized for this zoom when tilted.
	 * Only the one shown is built. Returns how many chips or discs. */
	function pkDrawStacks() {
		pkView = P.chipView(map.getPitch(), pkView);
		if (pkView === '3d') {
			const zoom = map.getZoom();
			const discs = P.stackDiscs(pkRows, zoom);
			pkSet('pk-discs', discs); pkSet('pk-chips', EMPTY);
			map.setLayoutProperty('pk-col-label', 'symbol-height-offset', P.columnTop(zoom));
			pkDiscZoom = zoom;
			return discs.features.length;
		}
		const chips = P.stackChips(pkRows);
		pkSet('pk-chips', chips); pkSet('pk-discs', EMPTY);
		pkDiscZoom = -1;
		return chips.features.length;
	}

	/** The map tilted or zoomed: stand the chips up, lay them down, or resize the discs. No query. */
	function pkTilt() {
		if (!pk.on || pkMode !== 'stacks') { pkView = P.chipView(map.getPitch(), pkView); return; }
		const v = P.chipView(map.getPitch(), pkView);
		const resize = v === '3d' && Math.abs(map.getZoom() - pkDiscZoom) >= P.DISC_REBUILD_ZOOM;
		if (v === pkView && !resize) return;
		pkView = v;
		pkStats.view = v;
		pkStats.drawn = pkDrawStacks();
		pkShow();
	}

	/** What a tapped spot says: the plain facts, and that a report is not a proven violation. */
	function pkHTML(r) {
		const types = String(r.types ?? '').split('; ').map((t) => `<li>${esc(t)}</li>`).join('');
		return `<div class="pop pk"><h4>Illegal parking reports to 311</h4>
			<p>${esc(r.n.toLocaleString('en-US'))} report${r.n === 1 ? '' : 's'} at this spot, ${esc(P.monthSpan(r.first, r.last))}</p>
			${r.addr ? `<h4>Address given</h4><p>${esc(r.addr)}</p>` : ''}
			<h4>By type</h4><ul>${types}</ul>
			<p class="pk-note">A report to 311 is not a proven violation. Source: NYC 311 via NYC Open Data, modified by BetaNYC.</p></div>`;
	}

	/** Set the boundary type, and optionally one area of it. */
	async function setArea(geo, id = '') {
		const src = /** @type {maplibregl.GeoJSONSource} */ (map.getSource('area'));
		if (geo === 'custom') return startDrawing();
		drawing = false;
		f.lngLats = [];
		showDraw([]);
		if (geo !== f.geo || !identifiers.length) {
			f.geo = geo;
			if (geo === 'citywide') {
				identifiers = [];
				src.setData({ type: 'FeatureCollection', features: [] });
			} else {
				const fc = await (await fetch(asset(`/data/boundaries/${geo}.geojson`))).json();
				identifiers = fc.features.map((x) => ({ id: x.properties.identifier, label: areaLabel(geo, x.properties) }))
					.sort((a, b) => (isNaN(a.id) || isNaN(b.id) ? a.label.localeCompare(b.label) : a.id - b.id));
				src.setData(fc);
				areaFC = fc;
			}
		}
		f.identifier = id;
		map.setFilter('area-selected', ['==', ['get', 'identifier'], id || '__none__']);
		const feat = id && areaFC?.features.find((x) => String(x.properties.identifier) === id);
		// keep the area clear of the right panel and the bottom stats bar
		if (feat) map.fitBounds(bbox(feat.geometry), { padding: phone ? 30 : { top: 80, left: 80, right: 330, bottom: 150 }, maxZoom: 17, duration: 600 });
		refresh();
	}

	// ---- Custom Area drawing (the original used Leaflet.Draw): click to add points, click the first
	// point or double-click to finish. Stored as lngLats, the original's URL key.
	function startDrawing() {
		f.geo = 'custom'; f.identifier = ''; identifiers = [];
		/** @type {maplibregl.GeoJSONSource} */ (map.getSource('area')).setData({ type: 'FeatureCollection', features: [] });
		map.setFilter('area-selected', ['==', ['get', 'identifier'], '__none__']);
		draft = []; drawing = true; f.lngLats = [];
		map.doubleClickZoom.disable();
		map.getCanvas().style.cursor = 'crosshair';
		showDraw([]);
		if (phone) sheetOpen = false;
	}
	function cancelDrawing() {
		drawing = false; draft = [];
		map.doubleClickZoom.enable();
		map.getCanvas().style.cursor = '';
		showDraw(f.lngLats);
	}
	function finishDrawing() {
		if (draft.length < 3) return;
		f.lngLats = draft.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]);
		cancelDrawing();
		refresh();
	}
	function showDraw(pts, closed = !drawing) {
		const src = /** @type {maplibregl.GeoJSONSource} */ (map.getSource('draw'));
		if (!src) return;
		const ring = pts.length ? [...pts, ...(closed ? [pts[0]] : [])] : [];
		src.setData({ type: 'FeatureCollection', features: [
			...(closed && pts.length > 2 ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] : []),
			...(ring.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } }] : []),
			...pts.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }))
		] });
	}

	/** [[w,s],[e,n]] of a (Multi)Polygon */
	function bbox(g) {
		let w = 180, so = 90, e = -180, no = -90;
		const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
		for (const p of polys) for (const ring of p) for (const [x, y] of ring) {
			if (x < w) w = x; if (x > e) e = x; if (y < so) so = y; if (y > no) no = y;
		}
		return [[w, so], [e, no]];
	}

	/** A tap on the parking layer: a circle zooms in, a pile or a spot opens its reports. */
	function parkingClick(e) {
		const pad = phone ? 12 : 4;
		const box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
		const layers = pkMode !== 'stacks' ? ['pk-circles'] : pkView === '3d' ? ['pk-discs'] : PK_STACKS;
		// A circle adds up the reports nearby: tap it to zoom in toward the chips.
		const hit = map.queryRenderedFeatures(/** @type {any} */ (box), { layers })[0];
		if (!hit) return false;
		const [lon, lat] = /** @type {any} */ (hit.geometry).coordinates;
		if (pkMode !== 'stacks') {
			map.easeTo({ center: [lon, lat], zoom: Math.min(Math.max(map.getZoom() + 2, P.CHIP_ZOOM), 19) });
			return true;
		}
		const r = pkRows[hit.properties.k];
		if (!r) return false;
		crash = null;
		if (phone) pkCard = r;
		else new maplibregl.Popup({ maxWidth: '230px', className: 'crash-pop' }).setLngLat([r.lon, r.lat]).setHTML(pkHTML(r)).addTo(map);
		return true;
	}

	function onpick(r) {
		picked = r;
		marker?.remove();
		marker = new maplibregl.Marker({ color: '#105b63' }).setLngLat([r.lon, r.lat]).addTo(map);
		map.flyTo({ center: [r.lon, r.lat], zoom: 15 });
	}

	// #83: the picked board's top 50 as numbered rings on the map, and a tap on one in the list flies there.
	let mapReady = $state(false);
	let boardShown = $derived(view === 'map' && f.geo === 'community_board' ? boardId(f.identifier) : '');
	$effect(() => {
		const id = boardShown;
		if (!mapReady) return;
		const src = /** @type {maplibregl.GeoJSONSource} */ (map.getSource('boardix'));
		if (!id) { src.setData(/** @type {any} */ (EMPTY)); return; }
		loadBoardIx(`${DATA}ix_cd.json`).then((d) => { if (boardShown === id) src.setData(/** @type {any} */ (boardPoints(boardRows(d, id)))); })
			.catch(() => src.setData(/** @type {any} */ (EMPTY)));
	});
	function flyToIx(r) {
		map.flyTo({ center: [r.lon, r.lat], zoom: 17 });
		if (phone) sheetOpen = false;
	}

	function pickArea(geo, id) {
		setArea(geo, id);
		if (phone && id) sheetOpen = false;
	}

	const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

	/** The original infowindow (nyc-crash-mapper src/index.html), one block per crash group at
	 * the spot. The same corner can be two groups when the NYPD wrote the streets in a different
	 * order (CHAMBERS ST & CENTRE ST, CENTRE ST & CHAMBERS ST); the original groups the same way. */
	function crashHTML(groups) {
		const rows = (p) => [['Total Crashes', p.total_crashes], ['On Street Name', p.on_street_name], ['Cross Street Name', p.cross_street_name],
			['Cyclists Injured', p.cyclist_injured], ['Cyclists Killed', p.cyclist_killed], ['Motorists Injured', p.motorist_injured],
			['Motorists Killed', p.motorist_killed], ['Pedestrians Injured', p.pedestrian_injured], ['Pedestrians Killed', p.pedestrian_killed],
			...(p.other_injured || p.other_killed ? [['Unknown Injured', p.other_injured], ['Unknown Killed', p.other_killed]] : [])]
			.map(([k, v]) => `<h4>${k}</h4><p>${esc(v)}</p>`).join('');
		return `<div class="pop">${groups.map((g) => `<div class="grp">${rows(g)}</div>`).join('')}</div>`;
	}

	/** Every crash group drawn at the tapped point, fatalities first. */
	function groupsAt(point, pad) {
		const hits = map.queryRenderedFeatures([[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]], { layers: ['crashes'] });
		if (!hits.length) return null;
		const top = hits.reduce((a, b) => (b.properties.rank > a.properties.rank ? b : a));
		const [x, y] = /** @type {any} */ (top.geometry).coordinates;
		const seen = new Set();
		return hits.filter((h) => {
			const [hx, hy] = /** @type {any} */ (h.geometry).coordinates;
			const k = `${h.properties.on_street_name}|${h.properties.cross_street_name}`;
			if (hx !== x || hy !== y || seen.has(k)) return false;
			seen.add(k);
			return true;
		}).map((h) => h.properties).sort((a, b) => b.rank - a.rank);
	}



	async function download() {
		const rows = await query(S.downloadSQL(params()));
		if (!rows.length) return;
		const cols = Object.keys(rows[0]);
		const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
		const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
		a.download = `crashes_${f.startDate}_${f.endDate}.csv`;
		a.click();
	}

	function go(v) {
		// Map -> chart: carry the map's boundary and area over, as the original Menu link did (issue 97).
		if (view === 'map' && CHART_VIEWS.includes(v)) {
			if (CHART_GEOS.includes(f.geo) && f.geo !== c.geo) { c.geo = f.geo; c.primary = ''; c.secondary = ''; }
			if (f.identifier) c.pendingId = String(f.identifier);
			// a drawn Custom Area goes with you, as the original's lngLats link key did
			c.lngLats = f.geo === 'custom' ? $state.snapshot(f.lngLats) : c.lngLats;
			// CHANGED (Noel, 2026-11-20, #74): the map's dates and filters go with you too. The original
			// reset to its own defaults (injuries only, the past year), so Compare could read "0 killed".
			// Period A is the map's dates; Period B is the same months a whole number of years earlier,
			// so the two periods start in the same month, last as long, and never overlap.
			if (f.startDate && f.endDate) {
				const years = Math.ceil((monthsBetween(f.startDate, f.endDate).length) / 12);
				c.p1start = f.startDate; c.p1end = f.endDate;
				c.p2start = addMonths(f.startDate, -12 * years); c.p2end = addMonths(f.endDate, -12 * years);
			}
			for (const g of ['injury', 'fatality']) {
				for (const t of ['cyclist', 'motorist', 'pedestrian']) c.filterType[g][t] = f.filterType[g][t];
				c.filterType[g].unknown = unknownLikeMap(f.filterType, g);
			}
			c.filterType.noInjuryFatality = f.filterType.noInjuryFatality;
			c.filterVehicle = { ...$state.snapshot(f.filterVehicle) };
		}
		if (CHART_VIEWS.includes(v)) c.view = v;
		view = v;
		writeHash();
		menuOpen = false;
		crash = null;
	}

	onMount(() => {
		const mq = matchMedia('(max-width: 767px)');
		phone = mq.matches;
		mq.addEventListener('change', (e) => (phone = e.matches));
		// A link to another view on this page (a board's link, an edited address) only changes the
		// hash, so the browser does not reload and readHash() never runs again. Reload so the link
		// opens what it names. writeHash() uses replaceState, which does not fire this event.
		addEventListener('hashchange', () => location.reload());

		map = new maplibregl.Map({
			container: mapEl,
			// Light gray basemap, the open stand-in for CARTO light_all. Self-hosted Protomaps later.
			style: 'https://tiles.openfreemap.org/styles/positron',
			center: [-73.96, 40.71],
			zoom: phone ? 10 : 10.5,
			attributionControl: { compact: true }
		});
		// Desktop uses the original's own zoom buttons (markup below); phones get MapLibre's.
		if (phone) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
		map.on('load', async () => {
			map.addSource('area', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
			map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#000', 'fill-opacity': 0.02 } });
			map.addSource('crashes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
			map.addLayer({
				id: 'crashes', type: 'circle', source: 'crashes',
				layout: { 'circle-sort-key': ['get', 'rank'] },
				paint: {
					'circle-color': ['get', 'color'],
					'circle-opacity': 0.9,
					// cartocss marker-width (diameter) halved: >8 24, <=1 8, <=2 12, <=3 16, <=5 20, else 8
					'circle-radius': ['case', ['>', ['get', 'total_crashes'], 8], 12, ['<=', ['get', 'total_crashes'], 1], 4,
						['<=', ['get', 'total_crashes'], 2], 6, ['<=', ['get', 'total_crashes'], 3], 8, ['<=', ['get', 'total_crashes'], 5], 10, 4],
					'circle-stroke-color': '#FFFAD5',
					'circle-stroke-width': 0.7
				}
			});
			// Illegal parking (311), #36: drawn under the crash dots, so crashes stay on top and clickable.
			// Stacked chips are SLAM's (v2 map page): one circle layer per level, each nudged up a fixed
			// number of screen pixels, so a stack keeps its height at every zoom.
			for (const id of ['pk-circles', 'pk-chips', 'pk-points', 'pk-discs']) map.addSource(id, { type: 'geojson', data: /** @type {any} */ (EMPTY) });
			const font = ['Noto Sans Bold']; // a font the OpenFreeMap style serves
			map.addLayer({ id: 'pk-circles', type: 'circle', source: 'pk-circles', layout: { visibility: 'none' },
				paint: { 'circle-radius': ['get', 'r'], 'circle-color': P.PARKING_COLOR, 'circle-opacity': P.CIRCLE_OPACITY,
					'circle-stroke-color': P.CIRCLE_EDGE, 'circle-stroke-width': 1 } }, 'crashes');
			map.addLayer({ id: 'pk-circles-label', type: 'symbol', source: 'pk-circles', filter: ['>=', ['get', 'r'], 11],
				layout: { visibility: 'none', 'text-field': ['number-format', ['get', 'n'], { locale: 'en-US' }], 'text-font': font, 'text-size': 11,
					'text-allow-overlap': false },
				paint: { 'text-color': '#fff', 'text-halo-color': P.CIRCLE_EDGE, 'text-halo-width': 1.4 } }); // above the crash dots, so counts stay whole
			PK_STACKS.forEach((id, i) => map.addLayer({ id, type: 'circle', source: 'pk-chips', filter: ['==', ['get', 'i'], i],
				layout: { visibility: 'none' },
				paint: { 'circle-radius': P.CHIP_RADIUS, 'circle-color': P.PARKING_COLOR, 'circle-stroke-color': P.PARKING_EDGE,
					'circle-stroke-width': 0.75, 'circle-translate': [0, -i * P.STACK_STEP_PX], 'circle-translate-anchor': 'viewport' } }, 'crashes'));
			map.addLayer({ id: 'pk-stack-label', type: 'symbol', source: 'pk-points', filter: ['>', ['get', 'n'], P.STACK_CAP],
				layout: { visibility: 'none', 'text-field': ['number-format', ['get', 'n'], { locale: 'en-US' }], 'text-font': font, 'text-size': 11,
					'text-allow-overlap': true, 'text-ignore-placement': true },
				paint: { 'text-color': P.CIRCLE_EDGE, 'text-halo-color': '#fff', 'text-halo-width': 1.5,
					'text-translate': [0, -(P.STACK_CAP * P.STACK_STEP_PX + 8)], 'text-translate-anchor': 'viewport' } });
			// Tilted map (#36): each chip a disc extruded off the street, base and top in meters per
			// feature (P.stackDiscs), under the crash dots like the flat chips.
			map.addLayer({ id: 'pk-discs', type: 'fill-extrusion', source: 'pk-discs', layout: { visibility: 'none' },
				paint: { 'fill-extrusion-color': P.DISC_COLOR, 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'],
					'fill-extrusion-opacity': 1 } }, 'crashes');
			// The total, just above a full column: symbol-height-offset (meters) lifts it off the street.
			map.addLayer({ id: 'pk-col-label', type: 'symbol', source: 'pk-points', filter: ['>', ['get', 'n'], P.STACK_CAP],
				layout: { visibility: 'none', 'text-field': ['number-format', ['get', 'n'], { locale: 'en-US' }], 'text-font': font, 'text-size': 11,
					'text-allow-overlap': true, 'text-ignore-placement': true, 'symbol-height-offset': P.columnTop(16) },
				paint: { 'text-color': P.CIRCLE_EDGE, 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
			for (const l of ['pk-circles', ...PK_STACKS, 'pk-discs']) {
				map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
				map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
			}
			map.on('moveend', () => parkingRefresh(false));
			// Tilt (#36): pitch fires all through a tilt, so the chips stand up as soon as it passes
			// P.TILT_ON; zoomend resizes the discs (pkTilt only rebuilds when the zoom moved enough).
			map.on('pitch', pkTilt);
			map.on('zoomend', pkTilt);
			// Boundary lines draw ABOVE the dots, so areas stay readable where crashes are dense.
			map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#333', 'line-width': 1.2, 'line-opacity': 0.8 } });
			map.addLayer({ id: 'area-selected', type: 'line', source: 'area', paint: { 'line-color': '#111', 'line-width': 3 }, filter: ['==', 'identifier', '__none__'] });
			// #83: the picked board's top 50, ringed and numbered by rank.
			map.addSource('boardix', { type: 'geojson', data: /** @type {any} */ (EMPTY) });
			map.addLayer({ id: 'boardix-ring', type: 'circle', source: 'boardix',
				paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 6, 16, 11], 'circle-color': '#fff', 'circle-opacity': 0.85,
					'circle-stroke-color': '#105b63', 'circle-stroke-width': 2 } });
			map.addLayer({ id: 'boardix-label', type: 'symbol', source: 'boardix',
				layout: { 'text-field': ['to-string', ['get', 'rank']], 'text-font': font, 'text-size': 10, 'text-allow-overlap': true,
					'symbol-sort-key': ['get', 'rank'] },
				paint: { 'text-color': '#105b63' } });
			// Taps get a bigger target on phones: look 12px around the finger.
			map.on('click', (e) => {
				if (drawing) {
					const first = draft[0] && map.project(/** @type {[number, number]} */ (draft[0]));
					if (first && draft.length > 2 && Math.hypot(first.x - e.point.x, first.y - e.point.y) < 12) return finishDrawing();
					draft = [...draft, [e.lngLat.lng, e.lngLat.lat]];
					showDraw(draft, false);
					return;
				}
				// Picking an area comes first (#27): with a boundary type chosen, a click on any area other
				// than the one already picked picks it, even over a crash dot. Inside the picked area,
				// a dot opens its crashes and an empty spot unpicks the area, as before.
				const area = map.getLayer('area-fill') ? map.queryRenderedFeatures(e.point, { layers: ['area-fill'] })[0] : null;
				const id = area ? String(area.properties.identifier) : '';
				if (area && id !== f.identifier) {
					crash = null;
					setArea(f.geo, id);
					return;
				}
				const groups = groupsAt(e.point, phone ? 12 : 3);
				if (groups) {
					if (phone) crash = groups;
					else new maplibregl.Popup({ maxWidth: '190px', className: 'crash-pop' })
						.setLngLat([groups[0].longitude, groups[0].latitude]).setHTML(crashHTML(groups)).addTo(map);
					return;
				}
				if (pk.on && parkingClick(e)) return;
				crash = null;
				if (area) setArea(f.geo, '');
			});
			map.on('dblclick', (e) => { if (drawing) { e.preventDefault(); finishDrawing(); } });
			map.addSource('draw', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
			map.addLayer({ id: 'draw-fill', type: 'fill', source: 'draw', filter: ['==', '$type', 'Polygon'], paint: { 'fill-color': '#105b63', 'fill-opacity': 0.08 } });
			map.addLayer({ id: 'draw-line', type: 'line', source: 'draw', filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#105b63', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
			map.addLayer({ id: 'draw-pts', type: 'circle', source: 'draw', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 4, 'circle-color': '#fff', 'circle-stroke-color': '#105b63', 'circle-stroke-width': 2 } });
			for (const l of ['crashes', 'area-fill']) {
				map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
				map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
			}

			connect(DATA);
			// The date range comes from meta.json, so no crash file has to load before the page can start.
			const meta = await (await fetch(`${DATA}meta.json`)).json();
			minMonth = meta.min_month; maxMonth = meta.max_month; maxDate = meta.max_date.slice(0, 10);
			ix.m = meta.intersections ?? null; // #65
			ix.b = meta.boundaries ?? null; // #82
			// Default like crashmapper.org: one month, last month (the current month is still filling in).
			const now = new Date();
			const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
			let def = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
			if (def > maxMonth) def = maxMonth;
			if (def < minMonth) def = minMonth;
			const h = readHash();
			const clamp = (v) => (v < minMonth ? minMonth : v > maxMonth ? maxMonth : v);
			f.startDate = h.start ? clamp(h.start) : def;
			f.endDate = h.end ? clamp(h.end) : def;
			if (f.startDate > f.endDate) f.endDate = f.startDate;
			if (h.center) map.jumpTo({ center: h.center, zoom: h.zoom ?? map.getZoom(), pitch: h.pitch, bearing: h.bearing });
			ready = true;
			mapReady = true;
			map.on('moveend', writeHash);
			if (h.parking) toggleParking();
			if (h.geo === 'custom' && f.lngLats.length) { f.geo = 'custom'; showDraw(f.lngLats); refresh(); }
			else if (h.geo !== 'citywide' && S.GEOS.includes(h.geo)) await setArea(h.geo, h.id);
			else refresh();
		});
	});

	let note = $derived(`${status} · ${ms} ms in your browser, no server`);
</script>

<svelte:head><title>NYC Crash Mapper (open source prototype)</title></svelte:head>

<div class="app" class:phone>
	<div class="map" bind:this={mapEl}></div>
	{#if pk.on && view === 'map'}
		<!-- #36: what the blue marks are, always in sight while the layer is on -->
		<div class="pk-key" role="note" aria-label="Illegal parking legend">
			<strong><i aria-hidden="true"></i>Illegal parking reports (311)</strong>
			<span>Reports, not proven violations. <button onclick={() => openModal('help')}>More</button></span>
		</div>
	{/if}

	{#if phone}
		<!-- on the chart pages the chart's own app bar takes over (#30) -->
		{#if view === 'map'}<header class="appbar">
			<button class="iconbtn menu-btn" aria-label="Menu" aria-expanded={menuOpen} onclick={() => (menuOpen = true)}>☰</button>
			<img class="logo" src={LOGO} alt="CHEKPEDS logo" />
			<h1 class="apptitle">NYC Crash Mapper</h1>
		</header>{/if}
	{:else}
		<!-- Desktop: the original layout (nyc-crash-mapper scss/_variables.scss): header over the map,
		     Map Options down the right (300px), stats along the bottom (120px). -->
		<header class="app-header">
			<a class="logo-link" href="https://chekpeds.com" target="_blank" rel="noopener noreferrer"><img class="logo" src={LOGO} alt="CHEKPEDS logo" /></a>
			<h1 class="header-title">NYC Crash Mapper</h1>
			<ul class="menu" aria-label="Views">
				{#each VIEWS as [k, label, built]}
					<li><button class:active={view === k} disabled={!built} title={built ? '' : 'Not in this prototype yet'} onclick={() => go(k)}>{label}</button></li>
				{/each}
				<NavExtras {openModal} />
			</ul>
		</header>
		<div class="zoom-controls">
			<button aria-label="Zoom in" onclick={() => map.zoomIn()}>+</button>
			<button aria-label="Zoom out" onclick={() => map.zoomOut()}>−</button>
		</div>
		<p class="map-stats-disclaimer"><strong>Note:</strong> Map data may differ from stats below due to lack of location information provided by the NYPD.</p>

		<aside class="ui app-options-filters" aria-label="Map Options">
			<details class="map-options" open>
				<summary>Map Options</summary>
				<div class="scroll">
					<Filters {f} {identifiers} {minMonth} {maxMonth} {maxDate} {picked} {drawing} oncancel={cancelDrawing}
						onchange={refresh} onarea={pickArea} {onpick} ondownload={download} {pk} onparking={toggleParking} onparkingtype={parkingType} onhelp={helpIx} onfly={flyToIx} />
				</div>
			</details>
		</aside>
		<section class="ui app-stats-legend" aria-label="Stats">
			{#if stats}<StatsBar {stats} {factors} startDate={f.startDate} endDate={f.endDate} {maxDate} />{:else}<p class="loading">{status}</p>{/if}
		</section>
		<p class="speed">{note}</p>
	{/if}

	<!-- Phone: stats bar, Map Options button, sheets -->
	{#if phone && view === 'map'}
		{#if pkCard}
			<section class="crash-card" aria-label="Illegal parking reports">
				<div class="ph"><h6>Illegal parking reports to 311</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (pkCard = null)}>✕</button></div>
				<p class="sub">{n(pkCard.n)} report{pkCard.n === 1 ? '' : 's'} at this spot, {P.monthSpan(pkCard.first, pkCard.last)}</p>
				<dl>
					{#if pkCard.addr}<dt>Address given</dt><dd>{pkCard.addr}</dd>{/if}
					{#each String(pkCard.types ?? '').split('; ') as t}
						{@const i = t.lastIndexOf(': ')}<dt>{t.slice(0, i)}</dt><dd>{t.slice(i + 2)}</dd>
					{/each}
				</dl>
				<p class="sub">A report to 311 is not a proven violation. Source: NYC 311 via NYC Open Data, modified by BetaNYC.</p>
			</section>
		{:else if crash}
			<section class="crash-card" aria-label="Crash details">
				{#each crash as c, i}
					<div class="ph">
						<h6>{[c.on_street_name, c.cross_street_name].filter(Boolean).join(' & ') || 'Unknown street'}</h6>
						{#if i === 0}<button class="iconbtn light" aria-label="Close" onclick={() => (crash = null)}>✕</button>{/if}
					</div>
					<p class="sub">{c.total_crashes} crash{c.total_crashes === 1 ? '' : 'es'} at this spot</p>
					<dl>
						<dt>Injured</dt><dd>{c.persons_injured}</dd><dt>Killed</dt><dd>{c.persons_killed}</dd>
						<dt>Pedestrians</dt><dd>{c.pedestrian_injured} inj · {c.pedestrian_killed} killed</dd>
						<dt>Cyclists</dt><dd>{c.cyclist_injured} inj · {c.cyclist_killed} killed</dd>
						<dt>Motorists</dt><dd>{c.motorist_injured} inj · {c.motorist_killed} killed</dd>
						{#if c.other_injured || c.other_killed}<dt>Unknown</dt><dd>{c.other_injured} inj · {c.other_killed} killed</dd>{/if}
					</dl>
				{/each}
			</section>
		{:else}
			<button class="fab" onclick={() => (sheetOpen = true)}>⚲ Map Options</button>
			<button class="statsbar" aria-expanded={statsOpen} onclick={() => (statsOpen = true)}>
				{#if stats}
					<span class="txt">
						<span class="t1">From {S.dayRange(f.startDate, f.endDate, maxDate).join(' – ')}</span>
						<span class="t2">{n(stats.total_crashes)} Total Crashes</span>
						<span class="t3">Fatalities {n(stats.persons_killed)} · Injuries {n(stats.persons_injured)}</span>
					</span>
					<span class="chev" aria-hidden="true">▲</span>
				{:else}<span class="txt">{status}</span>{/if}
			</button>
		{/if}
	{/if}

	{#if phone && (sheetOpen || statsOpen || menuOpen)}
		<button class="scrim" class:over={menuOpen} aria-label="Close" onclick={() => { sheetOpen = statsOpen = menuOpen = false; }}></button>
	{/if}

	{#if phone && sheetOpen}
		<Sheet title="Map Options" onclose={() => (sheetOpen = false)}>
			<Filters {f} {identifiers} {minMonth} {maxMonth} {maxDate} {picked} folded {drawing} oncancel={cancelDrawing}
				onchange={refresh} onarea={pickArea} {onpick} ondownload={download} {pk} onparking={toggleParking} onparkingtype={parkingType} onhelp={helpIx} onfly={flyToIx} />
		</Sheet>
	{/if}

	{#if phone && statsOpen && stats}
		<Sheet title="Stats" onclose={() => (statsOpen = false)}>
			<Stats {stats} {factors} startDate={f.startDate} endDate={f.endDate} {maxDate} {note} />
		</Sheet>
	{/if}

	{#if phone && menuOpen}
		<nav class="drawer" aria-label="Menu">
			<div class="dhead">
				<button class="iconbtn" aria-label="Close menu" onclick={() => (menuOpen = false)}>✕</button>
				<img class="logo" src={LOGO} alt="" /><span class="apptitle small">NYC Crash Mapper</span>
			</div>
			<ul>
				{#each VIEWS as [k, label, built]}
					<li><button class:active={view === k} disabled={!built} onclick={() => go(k)}>{label}{#if !built}<small>not in prototype yet</small>{/if}</button></li>
				{/each}
				<li class="sep"></li>
				<li><button onclick={() => openModal('about')}>About</button></li>
				<li><button onclick={() => openModal('disclaimer')}>Disclaimer</button></li>
				<li><button onclick={() => openModal('copyright')}>Copyright</button></li>
				<li><button onclick={() => openModal('help')}>Help</button></li>
				<li><button onclick={() => openModal('share-url')}>Share</button></li>
			</ul>
		</nav>
	{/if}

	<!-- The same chart pages on phones and desktops (#30): on a phone, Chart Options is a slide-up
	     sheet like Map Options, so a shared chart link opens the same chart and areas anywhere. -->
	{#if CHART_VIEWS.includes(view)}
		<ChartView {c} {minMonth} {maxMonth} {phone} logo={LOGO} views={VIEWS.map(([k, l]) => [k, l])} {go} {openModal} onstate={writeHash}
			onmenu={() => (menuOpen = true)}
			ondraw={() => { go('map'); startDrawing(); }}>
			{#snippet chart(ctx)}
				{#if c.view === 'rank'}
					<Rank {ctx} {c} slot={ctx.slot} />
				{:else if ctx.slot === 'main' && c.view === 'trend'}
					<Trend {ctx} {c} onstate={writeHash} />
				{:else if c.view === 'compare' && ctx.slot !== 'controls'}
					<Compare {ctx} {c} slot={ctx.slot} />
				{:else if c.view === 'vehicle' && ctx.slot !== 'controls'}
					<Vehicle {ctx} {c} slot={ctx.slot} />
				{/if}
			{/snippet}
		</ChartView>
	{/if}
	{#if modal}<Modal type={modal} minDate={minMonth} onclose={() => (modal = '')} />{/if}
</div>

<style>
	/* Colors from nyc-crash-mapper/scss/_variables.scss (as captured in the approved mockups) */
	:global(:root) {
		--yellow-orange: #fecc5c; --orange: #fd8d3c; --orange-red: #f03b20;
		--marine: #105b63; --marine-light: #18868f; --title: #3f9aa1; --off-white: #fffad5;
		--grey: #3d3d3d; --ui-grey: rgba(61, 61, 61, .94); --btn-hover: #fedd8f;
		--roboto: Roboto, 'Helvetica Neue', Helvetica, Arial, sans-serif;
	}
	:global(html, body) { margin: 0; height: 100%; font-family: var(--roboto); background: #f2f1ee; }
	:global(*) { box-sizing: border-box; }
	.app { position: fixed; inset: 0; overflow: hidden; color: var(--off-white); }
	.map { position: absolute; inset: 0; }
	h1, h2, h5, h6 { margin: 0; }

	/* ===== desktop: the original layout and sizes (scss/_variables.scss, components/*.scss) ===== */
	.app-header { position: absolute; top: 8px; left: 10px; height: 48px; z-index: 4; display: flex; align-items: center; gap: 10px;
		padding: 0 14px 0 10px; max-width: calc(100vw - 320px); background: rgba(255, 255, 255, .92); border-radius: 4px; box-shadow: 0 1px 4px rgba(0, 0, 0, .25); }
	.logo { width: 33px; height: 33px; flex: 0 0 33px; display: block; }
	.logo-link { display: block; line-height: 0; }
	.header-title { font-size: clamp(16px, 1.9vw, 26px); font-weight: 400; color: var(--marine-light); text-transform: uppercase; white-space: nowrap; }
	.menu { --menu-pad: clamp(4px, .7vw, 10px); flex: 0 0 auto; display: flex; list-style: none; margin: 0 0 0 6px; padding: 0; gap: clamp(0px, .5vw, 10px); }
	.menu button { border: 0; background: none; padding: 0 var(--menu-pad); font: 400 14px var(--roboto); color: var(--marine-light); cursor: pointer; }
	.menu button:hover:not(:disabled) { color: var(--marine); }
	.menu button.active { font-weight: 700; }
	.menu button:disabled { cursor: not-allowed; opacity: .55; }
	/* Narrow desktop windows: the title words give way so the menu fits in the header box (#44).
	   The logo stays, and screen readers still get the title. */
	@media (max-width: 1180px) {
		.app-header .header-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
	}
	.zoom-controls { position: absolute; z-index: 4; left: 10px; top: 66px; width: 30px; display: flex; flex-direction: column; }
	.zoom-controls button { width: 30px; height: 35px; padding: 0; border: 1px solid var(--marine-light); background: var(--off-white);
		color: var(--marine-light); font-size: 20px; line-height: 25px; cursor: pointer; }
	.zoom-controls button:first-child { border-bottom: none; }
	.zoom-controls button:hover { background: var(--btn-hover); color: var(--marine); border-color: var(--marine); }
	.ui { position: absolute; z-index: 3; box-sizing: border-box; background: var(--ui-grey); color: var(--off-white); }
	.app-options-filters { top: 0; right: 0; bottom: 0; width: 300px; display: flex; flex-direction: column; padding: 10px 0 0 10px; }
	.map-options { flex: 1; min-height: 0; display: flex; flex-direction: column; border-bottom: 1px solid var(--off-white); }
	.map-options[open] { overflow: hidden; }
	.map-options > summary { list-style: none; display: flex; justify-content: space-between; cursor: pointer; text-transform: uppercase;
		font-weight: 500; font-size: 14px; padding: 4px 10px 10px 0; border-bottom: 1px solid var(--off-white); }
	.map-options > summary::-webkit-details-marker { display: none; }
	.map-options > summary::after { content: '+'; font-size: 18px; line-height: 14px; }
	.map-options[open] > summary::after { content: '–'; }
	.map-options .scroll { overflow-y: auto; overflow-x: hidden; height: calc(100% - 30px); max-height: calc(100vh - 52px); padding-bottom: 16px; }
	.app-stats-legend { left: 0; bottom: 0; width: calc(100vw - 300px); height: 120px; }
	.loading { margin: 12px; }
	/* its own line above the map credits, which sit bottom left (#45) */
	.map-stats-disclaimer { position: absolute; z-index: 2; bottom: 156px; left: 10px; right: 310px; margin: 0; font-size: 11px; color: var(--marine-light); }
	.speed { position: absolute; z-index: 2; bottom: 121px; right: 310px; margin: 0; font-size: 10px; color: #777; display: none; }
	:global(.maplibregl-ctrl-bottom-right) { right: auto; left: 0; bottom: 116px; }
	.app:not(.phone) :global(.maplibregl-ctrl-attrib) { background: transparent; }

	/* popup: the original's dark infowindow */
	:global(.crash-pop .maplibregl-popup-content) { background: var(--ui-grey); color: var(--off-white); border-radius: 4px; padding: 10px 18px 6px 10px;
		max-height: 320px; overflow-y: auto; font-family: var(--roboto); }
	:global(.crash-pop .maplibregl-popup-tip) { border-top-color: var(--ui-grey) !important; border-bottom-color: var(--ui-grey) !important; }
	:global(.crash-pop .maplibregl-popup-close-button) { color: var(--off-white); font-size: 18px; }
	:global(.pop h4) { margin: 0; font-size: 12px; font-weight: 700; }
	:global(.pop p) { margin: 0 0 4px; font-size: 11px; }
	:global(.pop .grp + .grp) { border-top: 1px solid var(--off-white); margin-top: 6px; padding-top: 6px; }

	.iconbtn { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: transparent;
		border-radius: 6px; color: var(--marine); font-size: 22px; padding: 0; cursor: pointer; }
	.iconbtn.light { color: var(--off-white); font-size: 18px; }


	/* ===== phone (approved mockups 2026-11-18) ===== */
	.appbar { position: absolute; z-index: 5; top: 0; left: 0; right: 0; height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 8px;
		background: rgba(250, 250, 250, .96); border-bottom: 1px solid #d8d8d8; }
	.apptitle { font-size: 19px; font-weight: 400; color: var(--title); text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
	.apptitle.small { font-size: 15px; }
	.appbar .logo, .dhead .logo { width: 30px; height: 30px; flex: 0 0 30px; }
	.phone :global(.maplibregl-ctrl-top-right) { top: 60px; }
	.phone :global(.maplibregl-ctrl-group button) { width: 44px; height: 44px; }
	.phone :global(.maplibregl-ctrl-bottom-right) { bottom: 80px; }
	.fab { position: absolute; right: 12px; bottom: 118px; z-index: 6; min-height: 48px; padding: 0 16px; border: 0; border-radius: 24px;
		background: var(--off-white); color: var(--marine); font: 700 14px var(--roboto); text-transform: uppercase; box-shadow: 0 2px 8px rgba(0, 0, 0, .35); cursor: pointer; }
	.statsbar { position: absolute; left: 0; right: 0; bottom: 0; height: 80px; z-index: 6; background: var(--ui-grey); color: var(--off-white);
		display: flex; align-items: center; padding: 8px 8px 8px 14px; gap: 8px; border: 0; border-top: 1px solid #555; text-align: left; font-family: var(--roboto); cursor: pointer; }
	.statsbar .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
	.t1 { font-weight: 500; text-transform: uppercase; font-size: 13px; }
	.t2 { font-weight: 700; font-size: 15px; text-transform: uppercase; }
	.t3 { font-size: 12.5px; opacity: .9; }
	.chev { width: 44px; height: 44px; flex: 0 0 44px; border: 1px solid #777; border-radius: 22px; display: grid; place-items: center; font-size: 14px; }
	.scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, .45); z-index: 7; border: 0; padding: 0; }
	/* the menu opens over the chart pages too (z-index 10) */
	.scrim.over { z-index: 11; }
	.drawer { position: absolute; top: 0; bottom: 0; left: 0; width: min(280px, 84%); background: #fafafa; z-index: 12; box-shadow: 2px 0 12px rgba(0, 0, 0, .4); }
	.dhead { height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 1px solid #ddd; }
	.drawer ul { list-style: none; margin: 0; padding: 8px 0; }
	.drawer li button { display: flex; flex-direction: column; justify-content: center; width: 100%; min-height: 52px; padding: 0 20px; border: 0;
		border-left: 4px solid transparent; background: none; text-align: left; color: var(--title); font: 17px var(--roboto); cursor: pointer; }
	.drawer li button.active { font-weight: 700; color: var(--marine); border-left-color: var(--yellow-orange); background: #fff6d9; }
	.drawer li button:disabled { color: #999; cursor: default; }
	.drawer small { font-size: 11.5px; color: #888; }
	.drawer .sep { height: 1px; background: #e2e2e2; margin: 6px 16px; }
	/* #36 legend on the map */
	.pk-key { position: absolute; z-index: 4; left: 50px; top: 66px; max-width: 250px; background: rgba(255, 255, 255, .94); color: #163a70;
		border-radius: 4px; box-shadow: 0 1px 4px rgba(0, 0, 0, .25); padding: 6px 10px; font-size: 12px; display: flex; flex-direction: column; gap: 2px; }
	.pk-key strong { display: flex; align-items: center; gap: 6px; }
	.pk-key i { width: 9px; height: 9px; border-radius: 50%; background: #2359a8; box-shadow: 0 0 0 1px #fff, 0 0 0 2px #163a70; }
	.pk-key button { border: 0; background: none; padding: 0; color: #2359a8; text-decoration: underline; font: inherit; cursor: pointer; }
	.phone .pk-key { left: 8px; top: 64px; max-width: calc(100% - 80px); }
	:global(.pop.pk ul) { margin: 0 0 4px; padding-left: 16px; font-size: 11px; }
	:global(.pop .pk-note) { margin-top: 6px; font-style: italic; }
	.crash-card { position: absolute; left: 10px; right: 10px; bottom: 12px; z-index: 9; max-height: 60%; overflow-y: auto; background: var(--ui-grey); border-radius: 12px; padding: 6px 6px 14px 14px; box-shadow: 0 4px 16px rgba(0, 0, 0, .4); }
	.crash-card .ph { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.crash-card h6 { font-size: 15px; font-weight: 700; }
	.crash-card .sub { font-size: 13px; margin: 0 0 8px; opacity: .9; }
	.crash-card dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0 8px 10px 0; font-size: 14px; }
	.crash-card dt { text-transform: uppercase; font-size: 11.5px; opacity: .8; align-self: center; }
	.crash-card dd { margin: 0; font-weight: 500; }
</style>
