<script>
	import { onMount, tick, untrack } from 'svelte';
	import * as maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	// MapLibre 6 runs its worker as a separate module; same fix as SLAM-v2's map page.
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { asset } from '$app/paths';
	import { getOne, onNewData, setDataDir } from '#lib/data/store.js';
	import { askCsv, askMap, openInjuries, openParking, openSummons, readAhead } from '#lib/data/ask.js';
	import LoadNotes from '#lib/LoadNotes.svelte';
	import * as P from '#lib/parking.js';
	import * as SM from '#lib/summons.js';
	import * as IJ from '#lib/injuries.js'; // injury disks demo (2026-12-06)
	import * as ST from '#lib/stations.js';
	import * as PN from '#lib/panels.js';
	import { createOverlay } from '#lib/overlay.svelte.js';
	import * as R from '#lib/range.js';
	import Filters from '#lib/Filters.svelte';
	import Stats from '#lib/Stats.svelte';
	import StatsBar from '#lib/StatsBar.svelte';
	import NavExtras from '#lib/NavExtras.svelte';
	import { areaLabel } from '#lib/areas.js';
	import Sheet from '#lib/Sheet.svelte';
	import { ix } from '#lib/ixstate.svelte.js';
	import { boardId, boardPoints, boardRows, loadBoardIx, ringCard, ringPopup } from '#lib/boardix.js';
	import { addMonths, monthsBetween, GEO_LABELS } from '#lib/chart/data.js';
	import { drawn } from '#lib/drawn.svelte.js';
	import { areaName, readDrawn, writeDrawn } from '#lib/drawn.js';

	maplibregl.setWorkerUrl(workerUrl);

	// Code-split heavy views (d3 + 4 chart pages) and Modal so the initial map load stays small.
	let ChartUI = $state(/** @type {any} */ (null));
	let chartUILoad = /** @type {Promise<any> | null} */ (null);
	function ensureChartUI() {
		if (ChartUI) return Promise.resolve(ChartUI);
		return (chartUILoad ??= Promise.all([
			import('#lib/chart/ChartView.svelte'),
			import('#lib/chart/Trend.svelte'),
			import('#lib/chart/Rank.svelte'),
			import('#lib/chart/Compare.svelte'),
			import('#lib/chart/Vehicle.svelte')
		]).then(([ChartView, Trend, Rank, Compare, Vehicle]) => {
			ChartUI = { ChartView: ChartView.default, Trend: Trend.default, Rank: Rank.default, Compare: Compare.default, Vehicle: Vehicle.default };
			return ChartUI;
		}).catch((e) => { chartUILoad = null; codeFailed(e); }));
	}
	let ModalCmp = $state(/** @type {any} */ (null));
	let modalLoad = /** @type {Promise<any> | null} */ (null);
	function ensureModal() {
		if (ModalCmp) return Promise.resolve(ModalCmp);
		return (modalLoad ??= import('#lib/Modal.svelte').then((m) => (ModalCmp = m.default)).catch((e) => { modalLoad = null; modal = ''; codeFailed(e); }));
	}

	/** What did not load, by what it was: one line each, with "Try again" (LoadNotes). */
	let failed = $state(/** @type {Record<string, { text: string, retry: () => void, button?: string }>} */ ({}));
	const fails = (key, text, retry) => (e) => { console.error(e); failed[key] = { text, retry: () => { delete failed[key]; retry(); } }; };
	/** Load the page again once the site answers, so nobody lands on the browser's own error page. */
	const loadAgain = (url, ifNot) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) }).then((r) => {
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		writeHash();
		location.reload();
	}).catch(ifNot);
	// newer data, or another version of the site, came out while this page was open: nothing more can be read of the old. The link keeps every choice.
	onNewData((what) => {
		const [text, button] = what === 'data' ? ['New data came out while this page was open.', 'Load it'] : ['This page changed.', 'Load it again'];
		const say = (more = '') => (failed.fresh = { text: text + more, button, retry: () => loadAgain(location.pathname, (e) => { console.error(e); say(' The site does not answer now.'); }) });
		say();
	});
	// a page's own code: the link already says what to open, so loading the page again is the surest retry
	const codeFailed = fails('code', 'This page did not load.', () => location.reload());

	// Same colors and size steps as nyc-crash-mapper/src/constants/cartocss.js
	const FATALITY = '#e31a1c'; // #110: bright red (was the original's #f03b20, too close to the injury orange)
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
		view: 'trend', geo: 'city_council', primary: '', secondary: '', pendingId: '', reference: 'citywide',
		p1start: addMonths(thisMonth, -12), p1end: thisMonth, p2start: addMonths(thisMonth, -24), p2end: addMonths(thisMonth, -12),
		trendAggMonths: 1,
		// unknown: NYPD's people of no stated type, counted like the map does (#74)
		filterType: { injury: { cyclist: true, motorist: true, pedestrian: true, unknown: true }, fatality: { cyclist: false, motorist: false, pedestrian: false, unknown: false }, noInjuryFatality: false },
		filterVehicle: { car: true, truck: true, motorcycle: true, bicycle: true, suv: true, busvan: true, scooter: true, other: true }
	});
	// Our own link keys for Unknown; vis.crashmapper.org had none.
	const UNKNOWN_KEYS = [['uinj', 'injury'], ['ufat', 'fatality']];
	/** The map counts Unknown people for a harm when all three types of it are on (data/crashes.js typeTest). */
	const unknownLikeMap = (ft, g) => ft[g].cyclist && ft[g].motorist && ft[g].pedestrian;
	const CHART_GEOS = GEO_LABELS.map(([k]) => k);
	// An old link's reference=custom opens on Citywide: a drawn area has its own line on Trend now (#125).
	const REFS = ['citywide', 'manhattan', 'bronx', 'queens', 'brooklyn', 'staten island'];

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
		drawn.list = readDrawn(q); // #86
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
		writeDrawn(q, drawn.list);
		for (const [k, g, t] of TYPE_KEYS) q.set(k, String(c.filterType[g][t]));
		for (const [k, g] of UNKNOWN_KEYS) q.set(k, String(c.filterType[g].unknown));
		for (const v of VEH_KEYS) q.set(`v${v}`, String(c.filterVehicle[v]));
		history.replaceState(null, '', `${location.pathname}#/?${q}`);
	}
	const LOGO = asset('/img/chekpeds-logo.png');
	const DATA = asset('/data/');
	let modal = $state(''); // about, help, disclaimer, copyright, share-url, share-fb, share-tw
	const openModal = (t) => { ensureModal(); modal = t; menuOpen = false; };
	// [About this list] under Intersection (#65): Help, scrolled to the entry on the 500.
	const helpIx = () => { openModal('help'); setTimeout(() => document.getElementById('help-intersections')?.scrollIntoView(), 50); };

	let f = $state({
		startDate: '', endDate: '', geo: 'citywide', identifier: '',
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
		const summons0 = bool('summons') === true; // #84
		const injuries0 = q.get('inj') === '1'; // injury disks demo
		topOn = q.get('top') === '1'; // #119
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
		if (!drawn.list.length) drawn.list = readDrawn(q);
		const lat = +q.get('lat'), lng = +q.get('lng'), zoom = +q.get('zoom');
		// a tilted or turned map keeps its tilt and turn in the link (#36: 3D chips)
		const pitch = Math.min(Math.max(+q.get('pitch') || 0, 0), 60), bearing = +q.get('bearing') || 0;
		return { start: m('startDate'), end: m('endDate'), geo: q.get('geo') ?? 'citywide', id,
			center: lat && lng ? [lng, lat] : null, zoom: zoom || null, pitch, bearing, parking: parking0, summons: summons0, injuries: injuries0 };
	}

	function writeHash() {
		if (!ready) return;
		if (view !== 'map') return writeChart();
		if (!mapReady) return;
		const c = map.getCenter();
		const q = new URLSearchParams({ lat: c.lat.toFixed(5), lng: c.lng.toFixed(5), zoom: String(Math.round(map.getZoom())),
			startDate: f.startDate, endDate: f.endDate, geo: f.geo, identifier: f.identifier ?? '',
			noInjFat: String(f.filterType.noInjuryFatality) });
		if (f.geo === 'custom') writeDrawn(q, drawn.list);
		for (const [k, g, t] of TYPE_KEYS) q.set(k, String(f.filterType[g][t]));
		for (const v of VEH_KEYS) q.set(`v${v}`, String(f.filterVehicle[v]));
		if (pk.s.on) q.set('parking', 'true'); // #36
		if (sm.s.on) q.set('summons', 'true'); // #84
		if (ij.s.on) q.set('inj', '1'); // injury disks demo
		if (topOn) q.set('top', '1'); // #119
		// tilt and turn only when used, so a flat map's link stays as it was
		if (Math.round(map.getPitch())) q.set('pitch', String(Math.round(map.getPitch())));
		if (Math.round(map.getBearing())) q.set('bearing', String(Math.round(map.getBearing())));
		if (view !== 'map') q.set('view', view);
		PN.writePanels(q, pn, compact); // full-screen map and folded panels (#102)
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
	let drawAt = 0; // which area is being drawn: 0 or 1 (#86)
	let drawFrom = ''; // the chart page that asked for the drawing; it opens again when the shape is done
	let ms = $state(0);
	// phone UI
	let phone = $state(false);
	let menuOpen = $state(false);
	let sheetOpen = $state(false);
	let statsOpen = $state(false);
	// Full-screen map and folded panels (#102; src/lib/panels.js). true = open.
	let pn = $state(PN.defaults());
	let compact = false; // a phone or a short screen: the legend starts folded
	/** Fold or open one panel, or the whole full-screen map; keep it in the link; resize the map. */
	function setPanel(/** @type {'full' | 'options' | 'stats' | 'legend'} */ k, /** @type {boolean} */ v) {
		if (pn[k] === v) return;
		pn[k] = v;
		if (k === 'full' && v) sheetOpen = statsOpen = false;
		writeHash();
		// The panels sit over the map, so its size does not change; resize anyway, after the DOM
		// has changed, so the canvas always matches its box (a phone toolbar can move as well).
		tick().then(() => map?.resize());
	}
	// #121: the 3D button. Tilting stands the piles up as columns, but nothing on screen said so.
	let tilted = $state(false);
	/** Tilt the map, or lay it back flat and north up (as BikeStat's button). */
	function toggle3d() {
		map.easeTo(tilted ? { pitch: 0, bearing: 0, duration: 600 } : { pitch: P.TILT_3D, duration: 600 });
	}
	const showStats = $derived(PN.shown(pn, 'stats'));

	/** @type {maplibregl.Map} */
	let map;
	let mapEl;
	let ready = false;
	let marker;
	let areaFC = null; // boundary polygons for the current type

	/** The map's filters. lngLats: the drawn areas' shapes, zero to two of them (#86). */
	const params = () => ({ ...$state.snapshot(f), lngLats: $state.snapshot(drawn.list).map((a) => a.ring) });
	const n = (v) => (v ?? 0).toLocaleString();

	const killed = (r) => r.persons_killed > 0 || r.cyclist_killed > 0 || r.pedestrian_killed > 0 || r.motorist_killed > 0;
	const injured = (r) => r.persons_injured > 0 || r.cyclist_injured > 0 || r.pedestrian_injured > 0 || r.motorist_injured > 0;

	/** The crashes on their way: which part has come (0: not known), and the same for a CSV. */
	let loading = $state(/** @type {{ crashes: number | null, csv: number | null }} */ ({ crashes: null, csv: null }));
	const part = (key, isMine) => ({ done, total }) => { if (isMine()) loading[key] = total ? done / total : 0; };
	const percent = (v) => (v ? ` ${Math.floor(v * 100)}%` : '');
	let crashRows = /** @type {any[]} */ ([]); // the dots on the map; a dot's `k` is its place here

	let refreshSeq = 0;
	async function refresh() {
		if (!ready) return;
		const mine = ++refreshSeq, isMine = () => mine === refreshSeq;
		const t0 = performance.now();
		const p = params();
		loading.crashes = 0;
		delete failed.crashes;
		status = 'Loading crashes…'; stats = null; factors = []; // never the last dates' numbers under these dates
		try {
			// a long range's numbers come first, its dots after (data/ask.js)
			const a = await askMap(p, { onProgress: part('crashes', isMine), onTotals: (t) => { if (isMine()) { stats = t.stats; factors = t.factors; } } });
			if (!isMine()) return; // a newer choice is on its way
			stats = a.stats; factors = a.factors; crashRows = a.rows;
			ms = Math.round(performance.now() - t0);
			status = `${crashRows.length.toLocaleString()} locations`;
		} catch (e) {
			if (!isMine()) return;
			stats = null; factors = []; crashRows = []; // nor the last dates' dots, nor numbers with no dots
			status = 'The crashes for these dates did not load.';
			fails('crashes', status, refresh)(e);
		}
		loading.crashes = null;
		if (!mapReady) return; // the numbers do not wait for the street map; startMap draws the dots
		drawCrashes();
		writeHash();
		for (const o of OVERLAYS) if (o.s.on) o.refresh(true);
	}
	function drawCrashes() {
		/** @type {maplibregl.GeoJSONSource} */ (map.getSource('crashes')).setData({
			type: 'FeatureCollection',
			features: crashRows.map((r, k) => ({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: [r.longitude, r.latitude] },
				properties: {
					k, total_crashes: r.total_crashes,
					color: killed(r) ? FATALITY : injured(r) ? INJURY : NONE,
					// draw order: fatalities on top, then injuries; smaller circles above bigger ones
					rank: (killed(r) ? 3 : injured(r) ? 2 : 1) * 1000 - Math.min(r.total_crashes, 999)
				}
			}))
		});
	}

	/** Everything still loading or not loaded, for LoadNotes. */
	let notes = $derived(failed.fresh ? [failed.fresh] : [
		...Object.values(failed),
		...OVERLAYS.filter((o) => o.s.on && o.s.failed).map((o) => ({ text: o.cfg.failText, retry: () => o.refresh(true) })),
		...(loading.crashes !== null ? [{ text: `Loading crashes…${percent(loading.crashes)}` }] : []),
		...(loading.csv !== null ? [{ text: `Loading the CSV…${percent(loading.csv)}` }] : []),
		...OVERLAYS.filter((o) => o.s.on && o.s.busy).map((o) => ({ text: `${o.cfg.busyText}${percent(o.s.progress)}` }))
	]);

	// ---- Map overlays under the crash dots: illegal parking (311, #36) and traffic summonses (NYPD,
	// #84), one engine for both (src/lib/overlay.svelte.js; thresholds and why: src/lib/parking.js).
	// Both can be on at once; their piles then stand side by side.
	const EMPTY = { type: 'FeatureCollection', features: [] };
	/** The station house shield (stations.js) as an image MapLibre can draw. */
	async function shieldImage() {
		const img = new Image();
		img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ST.shieldSVG())}`;
		await img.decode();
		return img;
	}
	let ovCard = $state(/** @type {{ kind: 'pk' | 'sm' | 'ij' | 'sh' | 'bix', r: any, groups?: any } | null} */ (null)); // phone: the tapped spot
	const ovDeps = (kind) => ({
		map: () => map, params, ready: () => ready && mapReady, onMap: () => view === 'map', phone: () => phone, others: () => OVERLAYS.filter((o) => o.cfg.key !== kind),
		onCard: (r) => { ovCard = r ? { kind, r } : null; if (r) crash = null; }, onToggle: () => writeHash(),
		visibleHeight
	});
	/** The map's height not covered by the phone header or stats bar, for the 3D columns' height. */
	function visibleHeight() {
		const c = map.getCanvas().getBoundingClientRect();
		const top = Math.max(c.top, document.querySelector('.appbar')?.getBoundingClientRect().bottom ?? 0);
		const bar = document.querySelector('.statsbar')?.getBoundingClientRect();
		const bottom = Math.min(c.bottom, bar && bar.height ? bar.top : c.bottom);
		return Math.max(100, bottom - top);
	}
	const pk = createOverlay({
		key: 'pk', label: 'Illegal parking reports (311)', shape: 'circle', side: -1,
		color: P.PARKING_COLOR, edge: P.PARKING_EDGE, disc: P.DISC_COLOR, circleEdge: P.CIRCLE_EDGE,
		meta: () => getOne('parking/meta.json'), types: (m) => m.descriptors.map((d) => d.descriptor),
		open: openParking, line: P.statusLine, popup: (r) => pkHTML(r), stats: '__crashmapperParking',
		failText: 'Illegal parking reports could not load.', busyText: 'Loading illegal parking reports…'
	}, ovDeps('pk'));
	const sm = createOverlay({
		key: 'sm', label: 'Traffic summonses (NYPD)', shape: 'square', side: 1,
		color: SM.SUMMONS_COLOR, edge: SM.EDGE, disc: SM.DISC_COLOR, circleEdge: SM.CIRCLE_EDGE,
		meta: () => getOne('summons/meta.json'), types: (m) => m.categories.map((c) => c.category),
		open: openSummons, line: SM.statusLine, popup: SM.popupHTML, stats: '__crashmapperSummons',
		failText: 'Traffic summonses could not load.', busyText: 'Loading traffic summonses…',
		groups: { order: SM.GROUP_ORDER, color: SM.groupColor, rowGroups: (r) => SM.groupCounts(r.cats) }
	}, { ...ovDeps('sm'), onToggle: () => { showStations(sm.s.on); writeHash(); } }); // #120: station houses come and go with the summonses
	// Injury disks demo (Noel, 2026-12-06): one disk per person hurt or killed, at the crash point,
	// beside the summons pile. Counts the crash files the map already loaded.
	const ij = createOverlay({
		key: 'ij', label: 'Injuries and deaths as disks', shape: 'disk', side: 0, extraR: IJ.EXTRA_R,
		color: IJ.INJ_COLOR, edge: IJ.EDGE, disc: IJ.INJ_COLOR, circleEdge: IJ.CIRCLE_EDGE,
		types: () => [], meta: () => IJ.metaFor(minMonth, maxMonth), open: openInjuries, line: IJ.statusLine, popup: IJ.popupHTML, stats: '__crashmapperInjuries',
		failText: 'Injury disks could not load.', busyText: 'Loading the disks…',
		groups: { order: IJ.GROUP_ORDER, color: IJ.groupColor, chip: IJ.chipStyle, rowGroups: IJ.rowGroups }
	}, { ...ovDeps('ij'),
		// disks on: the crash dots hide (they would sit on the disks); off: they come back
		onToggle: () => {
			map.setLayoutProperty('crashes', 'visibility', IJ.crashDotsVisibility(ij.s.on));
			/** @type {any} */ (window).__crashmapperDots = map.getLayoutProperty('crashes', 'visibility'); // read back, for the browser checks
			writeHash();
		}
	});
	const OVERLAYS = [pk, ij, sm];

	/** What a tapped parking spot says: the plain facts, and that a report is not a proven violation. */
	function pkHTML(r) {
		const types = String(r.types ?? '').split('; ').map((t) => `<li>${esc(t)}</li>`).join('');
		return `<div class="pop pk"><h4>Illegal parking reports to 311</h4>
			<p>${esc(r.n.toLocaleString('en-US'))} report${r.n === 1 ? '' : 's'} at this spot, ${esc(P.monthSpan(r.first, r.last))}</p>
			${r.addr ? `<h4>Address given</h4><p>${esc(r.addr)}</p>` : ''}
			<h4>By type</h4><ul>${types}</ul>
			<p class="pk-note">A report to 311 is not a proven violation. Source: NYC 311 via NYC Open Data, modified by BetaNYC.</p></div>`;
	}

	// ---- NYPD station houses (#99): shown with the traffic summonses (#120), every house whatever the filters.
	let sh = $state({ on: false, fc: /** @type {any} */ (null), line: '' });
	async function showStations(on) {
		if (sh.on === on) return;
		sh.on = on;
		sh.line = '';
		if (sh.on && !sh.fc) {
			try { sh.fc = await getOne('context/station_houses.geojson'); }
			catch (e) {
				if (!sh.on) return;
				sh.on = false;
				sh.line = 'Station houses could not load.';
				fails('stations', sh.line, () => showStations(sm.s.on))(e);
				return;
			}
			/** @type {maplibregl.GeoJSONSource} */ (map.getSource('sh')).setData(/** @type {any} */ (ST.visible(sh.fc)));
		}
		map.setLayoutProperty('sh-shields', 'visibility', sh.on ? 'visible' : 'none');
		if (!sh.on && ovCard?.kind === 'sh') ovCard = null;
	}
	function stationClick(e) {
		if (!sh.on) return false;
		const pad = phone ? 12 : 6;
		const hit = map.queryRenderedFeatures(/** @type {any} */ ([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]]), { layers: ['sh-shields'] })[0];
		const house = hit && sh.fc?.features[hit.properties.k];
		if (!house) return false;
		crash = null;
		if (phone) ovCard = { kind: 'sh', r: house.properties };
		else new maplibregl.Popup({ maxWidth: '240px', className: 'crash-pop' }).setLngLat(/** @type {any} */ (house.geometry.coordinates)).setHTML(ST.popup(house.properties)).addTo(map);
		return true;
	}

	// Each switch gets a number; a slow boundary file that lands after a newer switch is dropped,
	// so the lines on the map always match the type picked last.
	let areaSeq = 0;
	/** Set the boundary type, and optionally one area of it. */
	async function setArea(geo, id = '') {
		await ensureMap(); // the panel works before the street map is there
		const seq = ++areaSeq;
		delete failed.area;
		const src = /** @type {maplibregl.GeoJSONSource} */ (map.getSource('area'));
		if (geo === 'custom') return drawn.list.length ? showCustom() : startDrawing(0);
		stopDrawing();
		drawFrom = ''; // a boundary was picked instead: the map leads again
		if (geo !== f.geo || !identifiers.length) {
			f.geo = geo;
			showDraw(); // takes the drawn areas off the map; they stay in the list
			f.identifier = id; // not the old type's area while the new file loads, nor its list, nor its shapes to click on
			identifiers = [];
			src.setData(/** @type {any} */ (EMPTY));
			if (geo !== 'citywide') {
				refresh(); // count while the lines load: the old area's numbers are not this one's
				let fc;
				try {
					fc = await getOne(`boundaries/${geo}.geojson`);
				} catch (e) {
					fc = EMPTY; // no lines beat the wrong type's lines
					if (seq === areaSeq) fails('area', 'The boundary lines did not load.', () => setArea(f.geo, f.identifier))(e);
				}
				if (seq !== areaSeq) return;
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
	// point or double-click to finish. Kept in drawn.list, up to two areas (#86).
	/** The map on the drawn areas, with no boundary type picked. */
	function showCustom() {
		areaSeq++; // a boundary file still loading must not draw its lines now
		f.geo = 'custom'; f.identifier = ''; identifiers = [];
		/** @type {maplibregl.GeoJSONSource} */ (map.getSource('area')).setData(/** @type {any} */ (EMPTY));
		map.setFilter('area-selected', ['==', ['get', 'identifier'], '__none__']);
		showDraw();
		refresh();
	}
	function startDrawing(i) {
		if (f.geo !== 'custom') showCustom();
		draft = []; drawing = true; drawAt = i;
		crash = null; ovCard = null; // a phone's card would hide the instructions
		map.doubleClickZoom.disable();
		map.getCanvas().style.cursor = 'crosshair';
		showDraw();
		if (phone) sheetOpen = false;
	}
	function stopDrawing() {
		drawing = false; draft = [];
		map.doubleClickZoom.enable();
		map.getCanvas().style.cursor = '';
		showDraw();
	}
	function cancelDrawing() {
		stopDrawing();
		if (drawFrom) go(drawFrom);
	}
	function finishDrawing() {
		if (draft.length < 3) return;
		drawn.list[drawAt] = { name: drawn.list[drawAt]?.name ?? '', ring: draft.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]) };
		stopDrawing();
		if (drawFrom) go(drawFrom);
		else refresh();
	}
	/** An area was removed on the map. */
	function drawnChanged() { showDraw(); refresh(); }
	/** Draw the finished areas and the one in progress. Two areas carry their names. */
	function showDraw() {
		const src = /** @type {maplibregl.GeoJSONSource} */ (map?.getSource('draw'));
		if (!src) return;
		const line = (ring) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } });
		const points = (ring) => ring.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
		const done = f.geo !== 'custom' ? [] : $state.snapshot(drawn.list).flatMap(({ ring }, i, all) => {
			if (drawing && i === drawAt) return []; // being drawn again
			const mid = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length);
			return [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } }, line([...ring, ring[0]]), ...points(ring),
				...(all.length > 1 ? [{ type: 'Feature', properties: { name: areaName(all, i) }, geometry: { type: 'Point', coordinates: mid } }] : [])];
		});
		src.setData(/** @type {any} */ ({ type: 'FeatureCollection', features: [...done, ...(draft.length > 1 ? [line(draft)] : []), ...points(draft)] }));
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

	function onpick(r) {
		picked = r;
		marker?.remove();
		marker = new maplibregl.Marker({ color: '#105b63' }).setLngLat([r.lon, r.lat]).addTo(map);
		map.flyTo({ center: [r.lon, r.lat], zoom: 15 });
	}

	// #83: the picked board's top 50 as numbered rings on the map, and a tap on one in the list flies there.
	// #119: only with the Top intersections switch on (link key top=1). A tester took the rings for disks.
	let topOn = $state(false);
	function toggleTop() { topOn = !topOn; writeHash(); }
	let mapReady = $state(false);
	let boardShown = $derived(topOn && view === 'map' && f.geo === 'community_board' ? boardId(f.identifier) : '');
	$effect(() => {
		const id = boardShown;
		if (!mapReady) return;
		const src = /** @type {maplibregl.GeoJSONSource} */ (map.getSource('boardix'));
		ringsOn = false;
		// #106: a new board closes the old board's ring card or popup. untrack: reading ovCard here must not
		// make every phone card re-run this effect (it would close the ring card as soon as it opened).
		untrack(() => { if (ovCard?.kind === 'bix') ovCard = null; });
		ringPop?.remove();
		ringPop = null;
		if (!id) { src.setData(/** @type {any} */ (EMPTY)); return; }
		loadBoardIx('ix_cd.json').then((d) => {
			if (boardShown !== id) return;
			const fc = boardPoints(boardRows(d, id));
			src.setData(/** @type {any} */ (fc));
			ringsOn = fc.features.length > 0; // #106: the legend names the rings only while they show
		}).catch(() => src.setData(/** @type {any} */ (EMPTY)));
	});
	let ringsOn = $state(false);
	/** @type {maplibregl.Popup | null} */
	let ringPop = null; // #106: the open ring popup (desktop), closed when the board changes
	/** #106: the numbered ring under a click, if any. */
	function ringAt(e) {
		const pad = phone ? 12 : 3;
		return map.queryRenderedFeatures(/** @type {any} */ ([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]]), { layers: ['boardix-ring'] })[0];
	}
	/** #106: a ring opens its rank, corner and counts, and never un-picks the board. Crash dots under
	 * the ring still show: below the ring in the popup, a button away on a phone. */
	function ringClick(e, hit) {
		const groups = groupsAt(e.point, phone ? 12 : 3);
		crash = null;
		if (phone) ovCard = { kind: 'bix', r: hit.properties, groups };
		else ringPop = new maplibregl.Popup({ maxWidth: '240px', className: 'crash-pop' }).setLngLat(/** @type {any} */ (hit.geometry).coordinates)
			.setHTML(ringPopup(hit.properties, ix.m) + (groups ? crashHTML(groups) : '')).addTo(map);
	}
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
			const r = crashRows[h.properties.k], k = `${r?.on_street_name}|${r?.cross_street_name}`;
			if (!r || hx !== x || hy !== y || seen.has(k)) return false;
			seen.add(k);
			return true;
		}).map((h) => ({ ...crashRows[h.properties.k], rank: h.properties.rank })).sort((a, b) => b.rank - a.rank);
	}



	async function download() {
		if (loading.csv !== null) return; // one at a time
		const p = params();
		loading.csv = 0;
		delete failed.csv;
		try {
			const parts = await askCsv(p, part('csv', () => true));
			if (parts.length) {
				const a = document.createElement('a');
				a.href = URL.createObjectURL(new Blob(parts, { type: 'text/csv' }));
				a.download = `crashes_${p.startDate}_${p.endDate}.csv`;
				a.click();
				setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
			}
		} catch (e) { fails('csv', 'The CSV did not load.', download)(e); }
		loading.csv = null;
	}

	function go(v) {
		// Map -> chart: carry the map's boundary and area over, as the original Menu link did (issue 97).
		// Not after drawing for a chart page: that page keeps the dates and filters it had (#86).
		if (view === 'map' && CHART_VIEWS.includes(v) && !drawFrom) {
			if (CHART_GEOS.includes(f.geo) && f.geo !== c.geo) { c.geo = f.geo; c.primary = ''; c.secondary = ''; }
			if (f.identifier) c.pendingId = String(f.identifier);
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
		if (CHART_VIEWS.includes(v)) {
			c.view = v;
			ensureChartUI();
		}
		view = v;
		drawFrom = '';
		if (drawing) stopDrawing();
		if (v === 'map') {
			ensureMap().then(() => {
				// the drawn areas may have changed on the chart pages
				if (f.geo === 'custom') { if (drawn.list.length) drawnChanged(); else setArea('citywide'); }
				else if (!mapStarted) startMap(initialHash); // opened on a chart link: the map starts now
				// a layer switched on just before leaving the map could not draw while away
				for (const o of OVERLAYS) o.refresh();
				writeHash();
			});
		} else {
			writeHash();
		}
		menuOpen = false;
		crash = null;
	}

	let mapInit = /** @type {Promise<void> | null} */ (null);
	let initialHash = /** @type {any} */ (null);
	let mapStarted = false;
	/** Run something on the map once it is there: the panel can be used while the street map loads. */
	const onMap = (fn) => (...a) => (mapReady ? fn(...a) : ensureMap().then(() => fn(...a)));

	function ensureMap() {
		if (mapInit) return mapInit;
		mapInit = new Promise((resolve) => {
			map = new maplibregl.Map({
				container: mapEl,
				// Light gray basemap, the open stand-in for CARTO light_all. Self-hosted Protomaps later.
				style: 'https://tiles.openfreemap.org/styles/positron',
				center: initialHash?.center ?? [-73.96, 40.71],
				zoom: initialHash?.zoom ?? (phone ? 10 : 10.5),
				pitch: initialHash?.pitch ?? 0,
				bearing: initialHash?.bearing ?? 0,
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
				// Map overlays (#36 parking, #84 summons): drawn under the crash dots, so crashes stay on top
				// and clickable. Stacked chips are SLAM's: one layer per level, each nudged up a fixed number
				// of screen pixels, so a stack keeps its height at every zoom.
				const font = ['Noto Sans Bold']; // a font the OpenFreeMap style serves
				// The injury disks (demo) stand at the crash point itself, so they draw ABOVE the crash dots,
				// or the dots would hide them; the other overlays stay under.
				for (const o of OVERLAYS) o.addLayers(o.cfg.key === 'ij' ? undefined : 'crashes', font);
				// NYPD station houses (#99): above the chips and the crash dots, so a shield is never hidden.
				map.addImage(ST.IMAGE, await shieldImage(), { pixelRatio: 2 });
				map.addSource('sh', { type: 'geojson', data: /** @type {any} */ (EMPTY) });
				map.addLayer({ id: 'sh-shields', type: 'symbol', source: 'sh', layout: { visibility: 'none', 'icon-image': ST.IMAGE,
					'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-anchor': 'bottom' } });
				map.on('mouseenter', 'sh-shields', () => (map.getCanvas().style.cursor = 'pointer'));
				map.on('mouseleave', 'sh-shields', () => (map.getCanvas().style.cursor = ''));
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
						showDraw();
						return;
					}
					// Picking an area comes first (#27): with a boundary type chosen, a click on any area other
					// than the one already picked picks it, even over a crash dot. Inside the picked area,
					// a dot opens its crashes and an empty spot unpicks the area, as before.
					// #106: a numbered ring is the picked board's own, so a click on one never picks another
					// area (a corner on a board line sits in both boards) and never unpicks this one. A station
					// shield or an overlay pile at the same spot still wins: the ring opens only when neither does.
					const ring = ringAt(e);
					const area = map.getLayer('area-fill') ? map.queryRenderedFeatures(e.point, { layers: ['area-fill'] })[0] : null;
					const id = area ? String(area.properties.identifier) : '';
					if (area && id !== f.identifier && !ring) {
						crash = null;
						setArea(f.geo, id);
						return;
					}
					if (stationClick(e)) return;
					// the nearest pile under the tap, of any layer (side-by-side piles are 9 px apart)
					const pile = () => OVERLAYS.map((o) => ({ o, d: o.distance(e) })).filter((x) => x.d < Infinity).sort((a, b) => a.d - b.d)[0];
					if (ring) {
						const near = pile();
						if (!(near && near.o.click(e))) ringClick(e, ring);
						return;
					}
					const groups = groupsAt(e.point, phone ? 12 : 3);
					if (groups) {
						// an open overlay or ring card draws over the crash card, so it closes (#106)
						if (phone) { crash = groups; ovCard = null; }
						else new maplibregl.Popup({ maxWidth: '190px', className: 'crash-pop' })
							.setLngLat([groups[0].longitude, groups[0].latitude]).setHTML(crashHTML(groups)).addTo(map);
						return;
					}
					const near = pile();
					if (near && near.o.click(e)) return;
					crash = null; ovCard = null; // an empty spot closes any open card
					if (area) setArea(f.geo, '');
				});
				map.on('dblclick', (e) => { if (drawing) { e.preventDefault(); finishDrawing(); } });
				map.addSource('draw', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
				map.addLayer({ id: 'draw-fill', type: 'fill', source: 'draw', filter: ['==', '$type', 'Polygon'], paint: { 'fill-color': '#105b63', 'fill-opacity': 0.08 } });
				map.addLayer({ id: 'draw-line', type: 'line', source: 'draw', filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#105b63', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
				map.addLayer({ id: 'draw-pts', type: 'circle', source: 'draw', filter: ['all', ['==', '$type', 'Point'], ['!has', 'name']], paint: { 'circle-radius': 4, 'circle-color': '#fff', 'circle-stroke-color': '#105b63', 'circle-stroke-width': 2 } });
				map.addLayer({ id: 'draw-label', type: 'symbol', source: 'draw', filter: ['has', 'name'],
					layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 13, 'text-allow-overlap': true },
					paint: { 'text-color': '#105b63', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
				for (const l of ['crashes', 'area-fill', 'boardix-ring']) {
					map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
					map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
				}
				mapReady = true;
				map.on('moveend', writeHash);
				map.on('pitch', () => (tilted = map.getPitch() > P.TILT_OFF));
				tilted = map.getPitch() > P.TILT_OFF; // a link that opens tilted
				resolve();
			});
		});
		return mapInit;
	}

	/** The map's first drawing, with the layers and area the link asked for. */
	async function startMap(h) {
		mapStarted = true;
		if (h.parking) pk.toggle();
		if (h.summons) sm.toggle();
		if (h.injuries) ij.toggle();
		if (h.geo === 'custom' && drawn.list.length) showCustom();
		else if (h.geo !== 'citywide' && R.GEOS.includes(h.geo)) await setArea(h.geo, h.id);
		else refresh();
	}

	onMount(async () => {
		// A phone turned sideways is wide but short: the desktop bars overlapped there (QA, 2026-12-06),
		// so a screen under PN.SHORT_PX tall gets the phone layout too.
		const mq = matchMedia(`(max-width: 767px), (max-height: ${PN.SHORT_PX - 1}px)`);
		phone = mq.matches;
		mq.addEventListener('change', (e) => (phone = e.matches));
		// a phone, or a phone turned sideways (short), starts with the legend folded (#102)
		compact = phone || innerHeight < PN.SHORT_PX;
		pn = PN.readPanels(new URLSearchParams(location.hash.replace(/^#\/?\??/, '')), compact);
		// A link to another view on this page (a board's link, an edited address) only changes the
		// hash, so the browser does not reload and readHash() never runs again. Reload so the link
		// opens what it names. writeHash() uses replaceState, which does not fire this event.
		addEventListener('hashchange', () => location.reload());

		setDataDir(DATA);
		const h = readHash();
		initialHash = h;

		start(h);
	});

	/** Read what the data covers, then show the numbers and the street map, whichever is ready first. */
	async function start(h) {
		const isChart = CHART_VIEWS.includes(view);
		const uiP = isChart ? ensureChartUI() : ensureMap();
		let meta;
		try { meta = await getOne('meta.json'); }
		catch (e) { status = 'The crash data did not load.'; return fails('meta', status, () => start(h))(e); }
		minMonth = meta.min_month; maxMonth = meta.max_month; maxDate = meta.max_date.slice(0, 10);
		ix.m = meta.intersections ?? null; // #65
		ix.b = meta.boundaries ?? null; // #82
		// Default like crashmapper.org: one month, last month (the current month is still filling in).
		const now = new Date();
		const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
		const clamp = (v) => (v < minMonth ? minMonth : v > maxMonth ? maxMonth : v);
		const def = clamp(`${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`);
		f.startDate = h.start ? clamp(h.start) : def;
		f.endDate = h.end ? clamp(h.end) : def;
		if (f.startDate > f.endDate) f.endDate = f.startDate;
		ready = true;
		if (!isChart) {
			if (h.geo === 'custom' && drawn.list.length) f.geo = 'custom';
			else if (R.GEOS.includes(h.geo)) { f.geo = h.geo; f.identifier = h.geo === 'citywide' ? '' : h.id; }
			refresh();
		}
		await uiP;
		if (isChart) return writeHash(); // the full link, as when the map loaded behind it
		startMap(h);
		map.once('idle', () => readAhead(def.slice(0, 4)).catch(() => {})); // after everything on screen; last month's year, also in January
	}

	let note = $derived(`${status} · ${ms} ms in your browser, no server`);
</script>

<svelte:head><title>NYC Crash Mapper (open source prototype)</title></svelte:head>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && pn.full && !modal) setPanel('full', false); }} />

<div class="app" class:phone class:full={pn.full} class:nostats={!showStats}>
	<div class="map" bind:this={mapEl}></div>
	{#if (pk.s.on || sm.s.on || ij.s.on || sh.on || ringsOn) && view === 'map' && !pn.full && !pn.legend}
		<!-- #102: the legend folded (a phone starts this way): one small button brings it back -->
		<button class="pk-key-btn" aria-expanded="false" aria-controls="pk-key" onclick={() => setPanel('legend', true)}>
			{#if sm.s.on}<i class="sq" style:background={SM.GROUPS[0].color} aria-hidden="true"></i>{:else if ij.s.on}<i class="ijd" aria-hidden="true"></i>{:else if pk.s.on}<i aria-hidden="true"></i>{:else if ringsOn}<i class="ring" aria-hidden="true"></i>{/if}Legend
		</button>
	{:else if (pk.s.on || sm.s.on || ij.s.on || sh.on || ringsOn) && view === 'map' && !pn.full}
		<!-- #36, #84, #99: what the marks are, in sight while a layer is on; folds away (#102) -->
		<div class="pk-key" id="pk-key" role="note" aria-label="Map layers legend">
			<button class="fold" aria-expanded="true" aria-controls="pk-key" aria-label="Fold the legend" title="Fold the legend" onclick={() => setPanel('legend', false)}>–</button>
			{#if pk.s.on}<strong><i aria-hidden="true"></i>Illegal parking reports (311)</strong>
				<span>Reports, not proven violations.</span>{/if}
			{#if sm.s.on}<strong><i class="sq" aria-hidden="true"></i>Traffic summonses (NYPD)</strong>
				<ul class="key-groups" aria-label="Summons colors by vehicle type">
					{#each SM.GROUPS as g}<li><i class="sq" style:background={g.color} aria-hidden="true"></i>{g.label}</li>{/each}
				</ul>
				<span>{SM.POINT_NOTE}</span>{/if}
			{#if ringsOn}<strong><i class="ring" aria-hidden="true"></i>Numbered rings</strong>
				<span>The top intersections here (up to 50) with the most crashes that injured or killed someone, numbered by rank. Click or tap one for its counts.</span>{/if}
			{#if sh.on}<strong><span class="shield" aria-hidden="true">{@html ST.shieldSVG(0.7)}</span>NYPD station houses</strong>{/if}
			{#if ij.s.on}<strong><i class="ijd" aria-hidden="true"></i>Injuries &amp; deaths (disks)</strong>
				<ul class="key-groups" aria-label="Injury and death disks by person type">
					{#each IJ.TYPES as t}
						<li><i class="ijd {t.mark}" style:background-color={IJ.INJ_COLOR} style:color={IJ.EDGE} aria-hidden="true"></i>{t.label} injured</li>
						<li><i class="ijd {t.mark}" style:background-color={IJ.KILLED_COLOR} style:color="#fff" aria-hidden="true"></i>{t.label} killed</li>
					{/each}
				</ul>
				<span>One disk per person. {#if tilted}In 3D the marks are hidden: click or tap a column to see who.{' '}{/if}{IJ.POINT_NOTE}</span>{/if}
			{#if [pk.s.on, ij.s.on, sm.s.on].filter(Boolean).length > 1}<span>Side by side, left to right: {[pk.s.on && 'parking', ij.s.on && 'injuries', sm.s.on && 'summonses'].filter(Boolean).join(', ')}. Tilted, all piles share one height scale, so taller means more.</span>{/if}
			<span><button onclick={() => openModal('help')}>More</button></span>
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
					<li><button class:active={view === k} aria-current={view === k ? 'page' : undefined} disabled={!built} title={built ? '' : 'Not in this prototype yet'} onclick={() => go(k)}>{label}</button></li>
				{/each}
				<NavExtras {openModal} />
			</ul>
		</header>
		<div class="zoom-controls">
			<button aria-label="Zoom in" onclick={() => map.zoomIn()}>+</button>
			<button aria-label="Zoom out" onclick={() => map.zoomOut()}>−</button>
			<button class="full-btn" aria-pressed={pn.full} title={pn.full ? 'Show the panels again' : 'Full-screen map: hide the panels'}
				aria-label="Full-screen map" onclick={() => setPanel('full', !pn.full)}>{pn.full ? '⤡' : '⤢'}</button>
			<button class="tilt-btn" aria-pressed={tilted} aria-label="3D map" title={tilted ? 'Back to a flat map' : 'Tilt the map to see the piles in 3D'} onclick={toggle3d}>3D</button>
		</div>
		{#if showStats}<p class="map-stats-disclaimer"><strong>Note:</strong> Map data may differ from stats below due to lack of location information provided by the NYPD.</p>{/if}

		{#if !pn.full}<aside class="ui app-options-filters" class:folded={!pn.options} aria-label="Map Options">
			<details class="map-options" open={pn.options} ontoggle={(e) => setPanel('options', e.currentTarget.open)}>
				<summary>Map Options</summary>
				<div class="scroll">
					<Filters {f} {identifiers} {minMonth} {maxMonth} {maxDate} {picked} {drawing} oncancel={cancelDrawing} ondraw={startDrawing} ondrawn={drawnChanged} onrename={() => { showDraw(); writeHash(); }}
						onchange={refresh} onarea={pickArea} {onpick} ondownload={download} pk={pk.s} onparking={onMap(pk.toggle)} onparkingtype={pk.setType} sm={sm.s} onsummons={onMap(sm.toggle)} onsummonstype={sm.setType} ij={ij.s} oninjuries={onMap(ij.toggle)} {sh} top={topOn} ontop={toggleTop} onhelp={helpIx} onrank={() => { if (phone) sheetOpen = false; go('rank'); }} onfly={flyToIx} />
				</div>
			</details>
		</aside>{/if}
		{#if showStats}
			<section class="ui app-stats-legend" aria-label="Stats">
				{#if stats || loading.crashes !== null}<StatsBar {stats} {factors} loading={percent(loading.crashes)} startDate={f.startDate} endDate={f.endDate} {maxDate} />{:else if view === 'map'}<p class="loading">{status}</p>{/if}
				<button class="fold-stats" aria-expanded="true" title="Fold the stats bar" onclick={() => setPanel('stats', false)}>Hide stats ▾</button>
			</section>
		{:else if !pn.full}
			<button class="show-stats" aria-expanded="false" onclick={() => setPanel('stats', true)}>Show stats ▴</button>
		{/if}
		<p class="speed">{note}</p>
	{/if}

	<!-- Phone: stats bar, Map Options button, sheets -->
	{#if phone && view === 'map'}
		{#if ovCard?.kind === 'pk'}
			{@const r = ovCard.r}
			<section class="crash-card" aria-label="Illegal parking reports">
				<div class="ph"><h6>Illegal parking reports to 311</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (ovCard = null)}>✕</button></div>
				<p class="sub">{n(r.n)} report{r.n === 1 ? '' : 's'} at this spot, {P.monthSpan(r.first, r.last)}</p>
				<dl>
					{#if r.addr}<dt>Address given</dt><dd>{r.addr}</dd>{/if}
					{#each String(r.types ?? '').split('; ') as t}
						{@const i = t.lastIndexOf(': ')}<dt>{t.slice(0, i)}</dt><dd>{t.slice(i + 2)}</dd>
					{/each}
				</dl>
				<p class="sub">A report to 311 is not a proven violation. Source: NYC 311 via NYC Open Data, modified by BetaNYC.</p>
			</section>
		{:else if ovCard?.kind === 'sm'}
			{@const c = SM.card(ovCard.r)}
			<section class="crash-card" aria-label="Traffic summonses">
				<div class="ph"><h6>{c.title}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (ovCard = null)}>✕</button></div>
				<p class="sub">{c.line}</p>
				<h6 class="card-h">By vehicle type</h6>
				<ul class="card-list">{#each c.cats as x}<li>{x}</li>{/each}</ul>
				<h6 class="card-h">Top violation codes</h6>
				<ul class="card-list">{#each c.codes as x}<li>{x}</li>{/each}</ul>
				{#if c.more}<p class="sub">and {c.more} more code{c.more === 1 ? '' : 's'}</p>{/if}
				<p class="sub">{c.notes.join(' ')} Source: NYPD via NYC Open Data, modified by BetaNYC. {SM.WORDS_NOTE}</p>
			</section>
		{:else if ovCard?.kind === 'ij'}
			{@const c = IJ.card(ovCard.r)}
			<section class="crash-card" aria-label={c.title}>
				<div class="ph"><h6>{c.title}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (ovCard = null)}>✕</button></div>
				<p class="sub">{c.line}</p>
				<h6 class="card-h">By person type</h6>
				<ul class="card-list">{#each c.rows as x}<li>{x}</li>{/each}</ul>
				<p class="sub">{c.notes.join(' ')} {c.source}</p>
			</section>
		{:else if ovCard?.kind === 'sh'}
			<section class="crash-card" aria-label="NYPD station house">
				<div class="ph"><h6>{ST.title(ovCard.r)}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (ovCard = null)}>✕</button></div>
				<p class="sub">{ovCard.r.address}{ovCard.r.borough ? `, ${ovCard.r.borough}` : ''}</p>
				<p class="sub">Source: <a href={ST.safeUrl(ovCard.r.source_url)} target="_blank" rel="noopener">NYPD's precincts page</a>, read {ovCard.r.checked}; placed on the map by BetaNYC.</p>
			</section>
		{:else if ovCard?.kind === 'bix'}
			{@const c = ringCard(ovCard.r, ix.m)}
			{@const g = ovCard.groups}
			<section class="crash-card" aria-label="Top intersection in this board">
				<div class="ph"><h6>{c.title}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (ovCard = null)}>✕</button></div>
				<ul class="card-list">{#each c.lines as x}<li>{x}</li>{/each}</ul>
				<p class="sub">{c.note}</p>
				{#if g}<p class="sub"><button class="link" onclick={() => { crash = g; ovCard = null; }}>Show the crashes for the dates picked</button></p>{/if}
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
		{:else if drawing}
			<section class="crash-card draw-help" aria-label="Drawing an area">
				<p>Tap the map to add points. Tap the first point again to finish. Drag to move the map.</p>
				<button onclick={cancelDrawing}>Cancel drawing</button>
			</section>
		{:else if !pn.full}
			<button class="fab" onclick={() => (sheetOpen = true)}>⚲ Map Options</button>
			{#if !pn.stats}
				<button class="show-stats" aria-expanded="false" onclick={() => setPanel('stats', true)}>Show stats ▴</button>
			{:else}
			<button class="statsbar" aria-expanded={statsOpen} onclick={() => (statsOpen = true)}>
				{#if stats || loading.crashes !== null}
					<span class="txt">
						<span class="t1">From {R.dayRange(f.startDate, f.endDate, maxDate).join(' – ')}</span>
						<span class="t2">{stats ? `${n(stats.total_crashes)} Total Crashes` : `Loading…${percent(loading.crashes)}`}</span>
						<span class="t3">Fatalities {stats ? n(stats.persons_killed) : '–'} · Injuries {stats ? n(stats.persons_injured) : '–'}</span>
					</span>
					<span class="chev" aria-hidden="true">▲</span>
				{:else}<span class="txt">{status}</span>{/if}
			</button>
			<button class="iconbtn light fold-bar" aria-label="Hide the stats bar" title="Hide the stats bar" onclick={() => setPanel('stats', false)}>▾</button>
			{/if}
		{/if}
		<button class="full-btn phone-full" aria-pressed={pn.full} aria-label="Full-screen map"
			title={pn.full ? 'Show the panels again' : 'Full-screen map: hide the panels'} onclick={() => setPanel('full', !pn.full)}>{pn.full ? '⤡' : '⤢'}</button>
		<button class="tilt-btn phone-tilt" aria-pressed={tilted} aria-label="3D map" title={tilted ? 'Back to a flat map' : 'Tilt the map to see the piles in 3D'} onclick={toggle3d}>3D</button>
	{/if}

	{#if phone && (sheetOpen || statsOpen || menuOpen)}
		<button class="scrim" class:over={menuOpen} aria-label="Close" onclick={() => { sheetOpen = statsOpen = menuOpen = false; }}></button>
	{/if}

	{#if phone && sheetOpen}
		<Sheet title="Map Options" onclose={() => (sheetOpen = false)}>
			<Filters {f} {identifiers} {minMonth} {maxMonth} {maxDate} {picked} folded {drawing} oncancel={cancelDrawing} ondraw={startDrawing} ondrawn={drawnChanged} onrename={() => { showDraw(); writeHash(); }}
				onchange={refresh} onarea={pickArea} {onpick} ondownload={download} pk={pk.s} onparking={onMap(pk.toggle)} onparkingtype={pk.setType} sm={sm.s} onsummons={onMap(sm.toggle)} onsummonstype={sm.setType} ij={ij.s} oninjuries={onMap(ij.toggle)} {sh} top={topOn} ontop={toggleTop} onhelp={helpIx} onrank={() => { if (phone) sheetOpen = false; go('rank'); }} onfly={flyToIx} />
		</Sheet>
	{/if}

	{#if phone && statsOpen && (stats || loading.crashes !== null)}
		<Sheet title="Stats" onclose={() => (statsOpen = false)}>
			<Stats {stats} {factors} loading={percent(loading.crashes)} startDate={f.startDate} endDate={f.endDate} {maxDate} {note} />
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
					<li><button class:active={view === k} aria-current={view === k ? 'page' : undefined} disabled={!built} onclick={() => go(k)}>{label}{#if !built}<small>not in prototype yet</small>{/if}</button></li>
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
	{#if CHART_VIEWS.includes(view) && ChartUI}
		{@const ChartView = ChartUI.ChartView}
		{@const Trend = ChartUI.Trend}
		{@const Rank = ChartUI.Rank}
		{@const Compare = ChartUI.Compare}
		{@const Vehicle = ChartUI.Vehicle}
		<ChartView {c} {minMonth} {maxMonth} {phone} logo={LOGO} views={VIEWS.map(([k, l]) => [k, l])} {go} {openModal} onstate={writeHash}
			onmenu={() => (menuOpen = true)}
			ondraw={(i) => { const from = view; go('map'); ensureMap().then(() => { startDrawing(i); drawFrom = from; }); }}>
			{#snippet chart(ctx)}
				{#if c.view === 'rank'}
					<Rank {ctx} {c} slot={ctx.slot} onhelp={helpIx} />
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
	{#if view === 'map' || failed.code || failed.fresh}<LoadNotes {notes} />{/if}
	{#if modal && ModalCmp}<ModalCmp type={modal} minDate={minMonth} onclose={() => (modal = '')} />{/if}
</div>

<style>
	/* Colors, fonts and focus: src/app.css (CHEKPEDS's colors as NYSDS tokens, #100). */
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
	.map-stats-disclaimer { position: absolute; z-index: 2; bottom: 156px; left: 10px; right: 310px; margin: 0; font-size: 11px; color: var(--marine);
		background: rgba(255, 255, 255, .85); padding: 1px 4px; justify-self: start; width: fit-content; }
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
	.drawer small { font-size: 11.5px; color: var(--hint); }
	.drawer .sep { height: 1px; background: #e2e2e2; margin: 6px 16px; }
	/* #36 legend on the map */
	.pk-key { position: absolute; z-index: 4; left: 50px; top: 66px; max-width: 250px; background: rgba(255, 255, 255, .94); color: #163a70;
		border-radius: 4px; box-shadow: 0 1px 4px rgba(0, 0, 0, .25); padding: 6px 10px; font-size: 12px; display: flex; flex-direction: column; gap: 2px; }
	.pk-key strong { display: flex; align-items: center; gap: 6px; }
	.pk-key i.sq { border-radius: 0; background: #105b63; }
	.pk-key i.ring, .pk-key-btn i.ring { background: #fff; box-shadow: 0 0 0 2px #105b63; } /* #106: like the map's numbered rings */
	.pk-key .shield { display: inline-flex; }
	.card-h { margin: 6px 0 2px; font-size: 12px; }
	.card-list { margin: 0 0 4px; padding-left: 16px; font-size: 12px; }
	.pk-key i { width: 9px; height: 9px; border-radius: 50%; background: #2359a8; box-shadow: 0 0 0 1px #fff, 0 0 0 2px #163a70; }
	.pk-key button { border: 0; background: none; padding: 0; color: #2359a8; text-decoration: underline; font: inherit; cursor: pointer; }
	.phone .pk-key { left: 8px; top: 64px; max-width: calc(100% - 80px); }
	:global(.pop.pk ul) { margin: 0 0 4px; padding-left: 16px; font-size: 11px; }
	:global(.pop .pk-note) { margin-top: 6px; font-style: italic; }
	/* #102: full-screen map, folded panels */
	.pk-key { padding-right: 30px; }
	.pk-key .fold { position: absolute; top: 2px; right: 2px; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 4px; background: none;
		color: #163a70; font-size: 18px; line-height: 22px; text-decoration: none; cursor: pointer; }
	.pk-key .fold:hover { background: #e8eef7; }
	.key-groups { list-style: none; margin: 0 0 2px 15px; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 1px 8px; }
	.key-groups li { display: flex; align-items: center; gap: 5px; font-size: 11px; }
	.pk-key i.sq, .pk-key-btn i.sq { box-shadow: 0 0 0 1px #1b1b1b; }
	.pk-key-btn { position: absolute; z-index: 4; left: 50px; top: 66px; min-height: 30px; display: flex; align-items: center; gap: 6px; padding: 0 10px;
		border: 0; border-radius: 4px; background: rgba(255, 255, 255, .94); color: #163a70; font: 500 12px var(--roboto); box-shadow: 0 1px 4px rgba(0, 0, 0, .25); cursor: pointer; }
	.pk-key-btn i { width: 9px; height: 9px; border-radius: 50%; background: #2359a8; }
	.pk-key-btn i.sq { border-radius: 0; }
	.pk-key i.ijd, .pk-key-btn i.ijd { width: 13px; height: 13px; flex: 0 0 auto; border-radius: 50%; background-color: #fd8d3c; box-shadow: 0 0 0 1px #1b1b1b; }
	/* the disks' marks, as on the map (piles.js onMark); `color` is the mark's ink */
	.pk-key i.dot { background-image: radial-gradient(circle, currentColor 2.5px, transparent 3px); }
	.pk-key i.stripe { background-image: linear-gradient(90deg, transparent 5px, currentColor 5px 8px, transparent 8px); }
	.pk-key i.cross { background-image: linear-gradient(currentColor, currentColor), linear-gradient(currentColor, currentColor);
		background-size: 9px 2px, 2px 9px; background-position: center; background-repeat: no-repeat; }
	.phone .pk-key { padding-right: 44px; }
	.phone .pk-key .fold { width: 40px; height: 40px; top: 0; right: 0; font-size: 22px; }
	.phone .pk-key-btn { left: 8px; top: 64px; min-height: 44px; font-size: 13px; }
	.zoom-controls .tilt-btn { margin-top: 6px; border-bottom: 1px solid var(--marine-light); font-size: 13px; font-weight: 700; }
	.zoom-controls .full-btn { margin-top: 6px; border-bottom: 1px solid var(--marine-light) !important; font-size: 18px; }
	.full-btn[aria-pressed='true'], .tilt-btn[aria-pressed='true'] { background: var(--marine); color: var(--off-white); }
	.app-options-filters.folded { bottom: auto; padding-bottom: 0; }
	.app-options-filters.folded .map-options { border-bottom: 0; }
	.fold-stats { position: absolute; top: -24px; right: 0; height: 24px; border: 0; border-radius: 4px 4px 0 0; background: var(--ui-grey); color: var(--off-white);
		font: 500 11px var(--roboto); text-transform: uppercase; cursor: pointer; padding: 0 10px; }
	.fold-stats:hover { text-decoration: underline; }
	.show-stats { position: absolute; z-index: 3; left: 10px; bottom: 26px; min-height: 30px; padding: 0 12px; border: 0; border-radius: 4px;
		background: var(--ui-grey); color: var(--off-white); font: 500 12px var(--roboto); text-transform: uppercase; box-shadow: 0 1px 4px rgba(0, 0, 0, .3); cursor: pointer; }
	.phone .show-stats { left: 12px; bottom: 16px; min-height: 44px; z-index: 6; }
	.nostats :global(.maplibregl-ctrl-bottom-right) { bottom: 0; }
	.app:not(.phone):not(.full).nostats :global(.maplibregl-ctrl-bottom-right) { left: 140px; }
	.app.phone.nostats :global(.maplibregl-ctrl-bottom-right) { bottom: 64px; }
	.app.phone.full :global(.maplibregl-ctrl-bottom-right) { bottom: 0; }
	.phone.nostats .fab { bottom: 16px; }
	.statsbar { padding-right: 56px; }
	.fold-bar { position: absolute; z-index: 7; right: 6px; bottom: 18px; }
	.phone-full { position: absolute; z-index: 6; right: 10px; top: 158px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 4px;
		background: #fff; color: #333; font-size: 22px; box-shadow: 0 0 0 2px rgba(0, 0, 0, .1); cursor: pointer; }
	.phone-tilt { position: absolute; z-index: 6; right: 10px; top: 210px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 4px;
		background: #fff; color: #333; font: 700 15px var(--roboto); box-shadow: 0 0 0 2px rgba(0, 0, 0, .1); cursor: pointer; }
	/* a phone on its side: beside the full-screen button, clear of Map Options */
	@media (max-height: 440px) { .phone-tilt { top: 158px; right: 64px; } }
	.crash-card { position: absolute; left: 10px; right: 10px; bottom: 12px; z-index: 9; max-height: 60%; overflow-y: auto; background: var(--ui-grey); border-radius: 12px; padding: 6px 6px 14px 14px; box-shadow: 0 4px 16px rgba(0, 0, 0, .4); }
	/* a link on the dark card (the station house source): the yellow, not the browser's blue (1.6:1) */
	.crash-card a { color: var(--yellow-orange); }
	.crash-card button.link { background: none; border: 0; padding: 0; font: inherit; color: var(--yellow-orange); text-decoration: underline; cursor: pointer; } /* #106 */
	.crash-card .ph { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.draw-help p { margin: 8px 8px 10px 0; font-size: 15px; line-height: 1.4; }
	.draw-help button { height: 44px; padding: 0 16px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine); font: 500 14px var(--roboto); cursor: pointer; }
	.crash-card h6 { font-size: 15px; font-weight: 700; }
	.crash-card .sub { font-size: 13px; margin: 0 0 8px; opacity: .9; }
	.crash-card dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0 8px 10px 0; font-size: 14px; }
	.crash-card dt { text-transform: uppercase; font-size: 11.5px; opacity: .8; align-self: center; }
	.crash-card dd { margin: 0; font-weight: 500; }
</style>
