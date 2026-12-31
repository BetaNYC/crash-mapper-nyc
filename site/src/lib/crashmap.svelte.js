// The map page's logic: its state, and what each choice does. The page and its panels read `s` and call these
// functions; the counting is in data/, the link in state/link.js, the drawing on the map in layers/.
import { tick, untrack } from 'svelte';
import { askCsv, askMap, readAhead } from './data/ask.js';
import { getOne, onNewData } from './data/store.js';
import { addressFile, addressName, findAddress, parse } from './address.js';
import { areaLabel } from './areas.js';
import { boardId, boardRows, loadBoardIx, ringPopup } from './boardix.js';
import { drawn } from './drawn.svelte.js';
import { crashDotsVisibility } from './injuries.js';
import { ix } from './ixstate.svelte.js';
import * as areas from './layers/areas.js';
import { STREETS, makeMap, pin, popup as popupAt } from './layers/basemap.js';
import * as dots from './layers/dots.js';
import * as drawing from './layers/drawing.js';
import * as houses from './layers/houses.js';
import * as rings from './layers/rings.js';
import { createPiles, nearest } from './layers/piles.svelte.js';
import { covered } from './opening.js';
import { SHORT_PX, defaults } from './panels.js';
import { TILT_3D, TILT_OFF } from './parking.js';
import { GEOS } from './range.js';
import { popup as housePopup } from './stations.js';
import { CHART_VIEWS, carryToChart, chartDefaults, chartLink, mapDefaults, mapLink, menuLinks, readLink } from './state/link.js';
import { keepPlace, keptPlace } from './state/place.js';
import { crashHTML } from './ui/popups.js';

const pad2 = (n) => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
const percent = (v) => (v ? ` ${Math.floor(v * 100)}%` : '');

/** Give the browser a file to save. */
function saveAs(name, parts) {
	const a = document.createElement('a');
	a.href = URL.createObjectURL(new Blob(parts, { type: 'text/csv' }));
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** Make the map page's logic. Call it once, while the page component starts. */
export function createCrashMap() {
	const s = $state({
		view: 'map', turns: 0, /* how often somebody went to another page */ f: mapDefaults(), c: chartDefaults(thisMonth()),
		minMonth: '', maxMonth: '', maxDate: '',
		status: 'Loading crashes…', ms: 0, stats: /** @type {any} */ (null), factors: /** @type {any[]} */ ([]),
		identifiers: /** @type {{ id: string, label: string }[]} */ ([]), // the boundary type's areas
		picked: /** @type {any} */ (null), // the address found
		crash: /** @type {any[] | null} */ (null), // phone: the tapped spot's crash groups
		card: /** @type {{ kind: 'pk' | 'sm' | 'ij' | 'sh' | 'bix', r: any, groups?: any } | null} */ (null), // phone: the tapped pile, house or ring
		drawing: false, tilted: false, mapReady: false,
		top: false, // #119: the board's rings, only with their switch on (a tester took them for disks)
		ringsOn: false, // #106: the legend names the rings only while they show
		houses: { on: false, line: '' },
		phone: false, menuOpen: false, sheetOpen: false, statsOpen: false,
		panels: defaults(), // full-screen map and folded panels (#102, panels.js); true = open
		failed: /** @type {Record<string, { text: string, retry: () => void, button?: string }>} */ ({}),
		loading: { crashes: /** @type {number | null} */ (null), csv: /** @type {number | null} */ (null) } // the part that has come; 0: not known
	});
	/** @type {import('maplibre-gl').Map} */
	let map;
	let el = /** @type {HTMLElement | undefined} */ (undefined);
	let ready = false; // the dates are known
	const loadId = Math.random(); // this load of the site, in its history steps
	let compact = false; // a phone or a short screen: the legend starts folded
	let link = /** @type {ReturnType<typeof readLink>} */ (/** @type {unknown} */ (null));
	let marker = /** @type {any} */ (null), ringPop = /** @type {any} */ (null);

	/** What did not load, by what it was; "Try again" runs `retry`. */
	const fails = (key, text, retry) => (e) => { console.error(e); s.failed[key] = { text, retry: () => { delete s.failed[key]; retry(); } }; };
	/** Load the page again once the site answers, so nobody lands on the browser's own error page. */
	const loadAgain = (url, ifNot) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) }).then(async (r) => {
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		// Safari remembers a code or style file that failed, over a reload too, until something asks for it again
		const files = /** @type {HTMLLinkElement[]} */ ([...document.querySelectorAll('head link[rel=modulepreload], head link[rel=stylesheet]')]).map((l) => l.href);
		await Promise.all(files.filter((f) => f.startsWith(location.origin)).map((f) => fetch(f, { signal: AbortSignal.timeout(15000) })));
		writeLink();
		location.reload();
	}).catch(ifNot);
	// newer data, or another version of the site, came out while this page was open: nothing more can be read of the old. The link keeps every choice.
	onNewData((what) => {
		const [text, button] = what === 'data' ? ['New data came out while this page was open.', 'Load it'] : ['This page changed.', 'Load it again'];
		const say = (more = '') => (s.failed.fresh = { text: text + more, button, retry: () => loadAgain(location.pathname, (e) => { console.error(e); say(' The site does not answer now.'); }) });
		say();
	});
	/** `fails`, for what only a fresh page can load. */
	const failsUntil = (key, text, url) => function failed(e) { fails(key, text, () => loadAgain(url, failed))(e); };
	/** The map's filters. lngLats: the drawn areas' shapes, zero to two of them (#86). */
	const params = () => ({ ...$state.snapshot(s.f), lngLats: $state.snapshot(drawn.list).map((a) => a.ring) });
	const pad = () => (s.phone ? 12 : 3); // taps get a bigger target on phones

	/** A desktop's popup, clear of the bar, the panels and the 24px "Hide stats" tab (it opens over the layer legend). */
	const popup = (at, html, width) => { const c = covered(false, s.panels); return popupAt(map, at, html, width, { ...c, bottom: c.bottom && c.bottom + 24 }); };

	const piles = createPiles({ map: () => map, popup, params, ready: () => ready && s.mapReady, onMap: () => s.view === 'map', phone: () => s.phone, visibleHeight }, {
		months: () => [s.minMonth, s.maxMonth],
		onCard: (kind, r) => { s.card = r ? { kind: /** @type {any} */ (kind), r } : null; if (r) s.crash = null; },
		onToggle: (kind, on) => {
			if (kind === 'sm') showHouses(on); // #120: station houses come and go with the summonses
			if (kind === 'ij') dots.show(map, crashDotsVisibility(on)); // the dots would sit on the disks
			writeLink();
		}
	});
	const { pk, sm, ij } = piles;
	/** The map's height not covered by the phone header or stats bar, for the 3D columns' height. */
	function visibleHeight() {
		const c = map.getCanvas().getBoundingClientRect();
		const top = Math.max(c.top, document.querySelector('.appbar')?.getBoundingClientRect().bottom ?? 0);
		const bar = document.querySelector('.statsbar')?.getBoundingClientRect();
		return Math.max(100, Math.min(c.bottom, bar && bar.height ? bar.top : c.bottom) - top);
	}

	const mapHash = () => mapLink({ f: s.f, drawn: drawn.list, panels: s.panels, compact, center: map.getCenter(), zoom: map.getZoom(),
		pitch: map.getPitch(), bearing: map.getBearing(), top: s.top, address: s.picked ? addressName(s.picked) : link.address,
		...Object.fromEntries(Object.entries({ parking: pk, summons: sm, disks: ij }).map(([k, o]) => [k, o.s.on || (!mapStarted && link[k])])) }); // the link's layers go on when the map starts
	/** Kept with each step in the browser's history (#148): its page, the charts' choices there, and which load of the site made it. */
	const mark = () => ({ at: s.view, by: loadId, c: $state.snapshot(s.c) });
	function writeLink() {
		if (!ready) return;
		if (s.view !== 'map') return history.replaceState(mark(), '', location.pathname + chartLink(s.c, drawn.list));
		if (!s.mapReady) return;
		history.replaceState(mark(), '', mapHash());
	}
	/** About is a page of its own (#154): before it opens, put every choice in the link, so Back returns to it. The street
	 * map may still be loading, and one page's link does not hold another's choices, so every page's link is kept beside it. */
	let mapPlace = '';
	function leave() {
		if (map && ready) mapPlace = mapHash();
		const links = ready ? menuLinks(s.view, mapPlace, s.view === 'map' && !drawFrom ? $state.snapshot(s.f) : null, $state.snapshot(s.c), $state.snapshot(drawn.list)) : undefined;
		if (links) history.replaceState(mark(), '', location.pathname + links[s.view]);
		keepPlace({ here: location.search + location.hash, links });
		s.menuOpen = false;
	}

	// ---- counting
	let asked = 0;
	const part = (key, isMine) => ({ done, total }) => { if (isMine()) s.loading[key] = total ? done / total : 0; };
	let rows = /** @type {any[]} */ ([]);
	async function refresh() {
		if (!ready) return;
		const mine = ++asked, isMine = () => mine === asked;
		const t0 = performance.now(), p = params();
		s.loading.crashes = 0;
		delete s.failed.crashes;
		s.status = 'Loading crashes…'; s.stats = null; s.factors = []; // never the last dates' numbers under these dates
		try {
			// a long range's numbers come first, its dots after (data/ask.js)
			const a = await askMap(p, { onProgress: part('crashes', isMine), onTotals: (t) => { if (isMine()) { s.stats = t.stats; s.factors = t.factors; } } });
			if (!isMine()) return; // a newer choice is on its way
			s.stats = a.stats; s.factors = a.factors; rows = a.rows;
			s.ms = Math.round(performance.now() - t0);
			s.status = `${rows.length.toLocaleString()} locations`;
		} catch (e) {
			if (!isMine()) return;
			s.stats = null; s.factors = []; rows = []; // nor the last dates' dots, nor numbers with no dots
			s.status = 'The crashes for these dates did not load.';
			fails('crashes', s.status, refresh)(e);
		}
		s.loading.crashes = null;
		if (!s.mapReady) return; // the numbers do not wait for the street map; startMap draws the dots
		dots.update(map, rows);
		writeLink();
		for (const o of piles.all) if (o.s.on) o.refresh(true);
	}
	async function download() {
		if (s.loading.csv !== null) return; // one at a time
		const p = params();
		s.loading.csv = 0;
		delete s.failed.csv;
		try {
			const parts = await askCsv(p, part('csv', () => true));
			if (parts.length) saveAs(`crashes_${p.startDate}_${p.endDate}.csv`, parts);
		} catch (e) { fails('csv', 'The CSV did not load.', download)(e); }
		s.loading.csv = null;
	}
	/** Everything still loading or not loaded (LoadNotes). */
	const notes = $derived(s.failed.fresh ? [s.failed.fresh] : [
		...Object.values(s.failed),
		...piles.all.filter((o) => o.s.on && o.s.failed).map((o) => ({ text: o.cfg.failText, retry: () => o.refresh(true) })),
		...(s.loading.crashes !== null ? [{ text: `Loading crashes…${percent(s.loading.crashes)}` }] : []),
		...(s.loading.csv !== null ? [{ text: `Loading the CSV…${percent(s.loading.csv)}` }] : []),
		...piles.all.filter((o) => o.s.on && o.s.busy).map((o) => ({ text: `${o.cfg.busyText}${percent(o.s.progress)}` }))
	]);

	// ---- areas. Each switch gets a number; a slow boundary file that lands after a newer switch is dropped,
	// so the lines on the map always match the type picked last.
	let areaTurn = 0;
	/** Set the boundary type, and optionally one area of it. The numbers and the list do not wait for the map. */
	async function setArea(geo, id = '') {
		const mine = ++areaTurn;
		delete s.failed.area;
		if (geo === 'custom') return drawn.list.length ? showCustom() : draw(() => { if (mine === areaTurn) startDrawing(0); });
		if (s.drawing) stopDrawing();
		drawFrom = ''; // a boundary was picked instead: the map leads again
		if (geo !== s.f.geo || !s.identifiers.length) {
			s.f.geo = geo;
			showDrawn(); // takes the drawn areas off the map; they stay in the list
			s.f.identifier = id; // not the old type's area while the new file loads, nor its list, nor its shapes to click on
			s.identifiers = [];
			draw(() => areas.update(map));
			if (geo !== 'citywide') {
				refresh(); // count while the lines load: the old area's numbers are not this one's
				let fc;
				try { fc = await getOne(`boundaries/${geo}.geojson`); }
				catch (e) { if (mine === areaTurn) fails('area', 'The boundary lines did not load.', () => setArea(s.f.geo, s.f.identifier))(e); }
				if (mine !== areaTurn) return;
				s.identifiers = (fc?.features ?? []).map((x) => ({ id: x.properties.identifier, label: areaLabel(geo, x.properties) }))
					.sort((a, b) => (isNaN(a.id) || isNaN(b.id) ? a.label.localeCompare(b.label) : a.id - b.id));
				draw(() => areas.update(map, fc)); // no lines beat the wrong type's lines
			}
		}
		s.f.identifier = id;
		draw(() => {
			const box = mine === areaTurn && areas.pick(map, id);
			// keep the area clear of the right panel and the bottom stats bar
			if (box) map.fitBounds(box, { padding: s.phone ? 30 : { top: 80, left: 80, right: 330, bottom: 150 }, maxZoom: 17, duration: 600 });
		});
		refresh();
	}
	/** From the panel. */
	function pickArea(geo, id) {
		setArea(geo, id);
		if (s.phone && id) s.sheetOpen = false;
	}

	// ---- drawing (the original used Leaflet.Draw): click to add points, click the first point or double-click to
	// finish. Kept in drawn.list, up to two areas (#86).
	let draft = /** @type {number[][]} */ ([]), drawAt = 0; // the points so far, and which area they are for
	let drawFrom = ''; // the chart page that asked for the drawing; it opens again when the shape is done
	function showDrawn() {
		if (s.mapReady) drawing.update(map, { list: s.f.geo === 'custom' ? $state.snapshot(drawn.list) : [], again: s.drawing ? drawAt : -1, draft });
	}
	/** The map on the drawn areas, with no boundary type picked. */
	function showCustom() {
		areaTurn++; // a boundary file still loading must not draw its lines now
		s.f.geo = 'custom'; s.f.identifier = ''; s.identifiers = [];
		draw(() => areas.update(map));
		drawnChanged();
	}
	function startDrawing(i) {
		if (s.f.geo !== 'custom') showCustom();
		draft = []; s.drawing = true; drawAt = i;
		s.crash = null; s.card = null; // a phone's card would hide the instructions
		map.doubleClickZoom.disable();
		map.getCanvas().style.cursor = 'crosshair';
		showDrawn();
		if (s.phone) s.sheetOpen = false;
	}
	function stopDrawing() {
		s.drawing = false; draft = [];
		map.doubleClickZoom.enable();
		map.getCanvas().style.cursor = '';
		showDrawn();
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
	/** A drawn area was added or removed. */
	function drawnChanged() { showDrawn(); refresh(); }
	const renamed = () => { showDrawn(); writeLink(); };
	/** A chart page asks for a shape: draw it on the map, then go back there. */
	function drawForChart(i) { const from = s.view; go('map'); ensureMap().then(() => { startDrawing(i); drawFrom = from; }); }

	// ---- station houses, the board's rings, an address
	async function showHouses(on) {
		if (s.houses.on === on) return;
		s.houses.on = on;
		s.houses.line = '';
		if (on) {
			try { houses.update(map, await getOne('context/station_houses.geojson')); }
			catch (e) {
				if (!s.houses.on) return;
				s.houses.on = false;
				s.houses.line = 'Station houses could not load.';
				return fails('stations', s.houses.line, () => showHouses(sm.s.on))(e);
			}
		}
		houses.show(map, s.houses.on);
		if (!s.houses.on && s.card?.kind === 'sh') s.card = null;
	}
	function toggleTop() { s.top = !s.top; writeLink(); }
	const board = $derived(s.top && s.view === 'map' && s.f.geo === 'community_board' ? boardId(s.f.identifier) : '');
	$effect(() => {
		const id = board;
		if (!s.mapReady) return;
		s.ringsOn = false;
		// #106: a new board closes the old board's ring card or popup. untrack: reading the card here must not
		// make every phone card run this again (it would close the ring card as soon as it opened).
		untrack(() => { if (s.card?.kind === 'bix') s.card = null; });
		ringPop?.remove();
		ringPop = null;
		if (!id) return rings.update(map);
		loadBoardIx('ix_cd.json').then((d) => {
			if (board !== id) return;
			const list = boardRows(d, id);
			rings.update(map, list);
			s.ringsOn = list.length > 0;
		}).catch(() => rings.update(map));
	});
	function flyToIx(r) {
		map.flyTo({ center: [r.lon, r.lat], zoom: 17 });
		if (s.phone) s.sheetOpen = false;
	}
	/** The address found and its pin; null takes both away. */
	function showAddress(r) {
		s.picked = r;
		link.address = ''; // the link's own is found, replaced or cleared
		delete s.failed.address;
		marker?.remove();
		marker = r && pin(map, [r.lon, r.lat]);
		writeLink();
	}
	function pickAddress(r) {
		showAddress(r);
		if (r) map.flyTo({ center: [r.lon, r.lat], zoom: 15 });
	}
	/** #159: the address in the link, from the City's address file again. The map stays where the link put it. */
	async function openAddress() {
		const asked = link.address, p = parse(asked);
		if (!asked) return;
		let r;
		try { r = p && findAddress(await getOne(addressFile(p.num)), p); }
		catch (e) { if (link.address === asked) fails('address', 'The City’s address file did not load.', openAddress)(e); return; }
		if (link.address === asked) showAddress(r ?? null); // not after a newer search
	}

	// ---- clicks
	function click(e) {
		if (s.drawing) {
			const first = draft[0] && map.project(/** @type {[number, number]} */ (draft[0]));
			if (first && draft.length > 2 && Math.hypot(first.x - e.point.x, first.y - e.point.y) < 12) return finishDrawing();
			draft = [...draft, [e.lngLat.lng, e.lngLat.lat]];
			return showDrawn();
		}
		// Picking an area comes first (#27): with a boundary type chosen, a click on any area other than the one
		// already picked picks it, even over a crash dot. Inside the picked area, a dot opens its crashes and an
		// empty spot unpicks the area, as before.
		// #106: a numbered ring is the picked board's own, so a click on one never picks another area (a corner on a
		// board line sits in both boards) and never unpicks this one. A station shield or a pile at the same spot
		// still wins: the ring opens only when neither does.
		const ring = rings.at(map, e.point, pad()), id = areas.at(map, e.point);
		if (id && id !== s.f.identifier && !ring) {
			s.crash = null;
			return setArea(s.f.geo, id);
		}
		if (houseClick(e)) return;
		if (ring) return nearest(piles.all, e)?.click(e) || ringClick(e, ring);
		const groups = dots.groupsAt(map, e.point, pad());
		if (groups) {
			// an open pile or ring card draws over the crash card, so it closes (#106)
			if (s.phone) { s.crash = groups; s.card = null; }
			else popup([groups[0].longitude, groups[0].latitude], crashHTML(groups), 216);
			return;
		}
		if (nearest(piles.all, e)?.click(e)) return;
		s.crash = null; s.card = null; // an empty spot closes any open card
		if (id) setArea(s.f.geo, '');
	}
	function houseClick(e) {
		const house = s.houses.on && houses.at(map, e.point, s.phone ? 12 : 6);
		if (!house) return false;
		s.crash = null;
		if (s.phone) s.card = { kind: 'sh', r: house.properties };
		else popup(house.geometry.coordinates, housePopup(house.properties), 266);
		return true;
	}
	/** #106: a ring opens its rank, corner and counts. Crash dots under it still show: below in the popup, a button away on a phone. */
	function ringClick(e, hit) {
		const groups = dots.groupsAt(map, e.point, pad());
		s.crash = null;
		if (s.phone) s.card = { kind: 'bix', r: hit.properties, groups };
		else ringPop = popup(hit.geometry.coordinates, ringPopup(hit.properties, ix.m) + (groups ? crashHTML(groups) : ''), 266);
	}

	// ---- the map itself
	let mapInit = /** @type {Promise<void> | null} */ (null), mapStarted = false;
	/** Make the street map, once. */
	function ensureMap() {
		if (mapInit) return mapInit;
		const made = makeMap(/** @type {HTMLElement} */ (el), link, { phone: s.phone, panels: s.panels, piles: piles.all, onclick: click, nostreets: failsUntil('streets', 'The streets did not load. The crashes and the layers still work.', STREETS),
			ondblclick: (e) => { if (s.drawing) { e.preventDefault(); finishDrawing(); } } });
		map = made.map;
		return (mapInit = made.there.then(() => {
			s.mapReady = true;
			map.on('moveend', writeLink);
			map.on('pitch', () => (s.tilted = map.getPitch() > TILT_OFF));
			s.tilted = map.getPitch() > TILT_OFF; // a link that opens tilted
		}));
	}
	/** Draw something, now or as soon as the map is there; in the order asked. */
	const draw = (fn) => (s.mapReady ? fn() : ensureMap().then(fn));
	/** Run something on the map once it is there: the panel can be used while the street map loads. */
	const onMap = (fn) => (...a) => (s.mapReady ? fn(...a) : ensureMap().then(() => fn(...a)));
	/** The map's first drawing, with the layers and area the link asked for. */
	async function startMap() {
		mapStarted = true;
		if (link.parking) pk.toggle();
		if (link.summons) sm.toggle();
		if (link.disks) ij.toggle();
		openAddress();
		// the area picked by now: the link's, or a newer choice
		if (s.f.geo === 'custom') { if (drawn.list.length) showCustom(); else setArea('citywide'); }
		else if (s.f.geo !== 'citywide') await setArea(s.f.geo, s.f.identifier);
		else refresh();
	}
	/** #121: tilt the map, or lay it back flat and north up (as BikeStat's button). Tilting stands the piles up. */
	const toggle3d = () => map.easeTo(s.tilted ? { pitch: 0, bearing: 0, duration: 600 } : { pitch: TILT_3D, duration: 600 });
	/** Fold or open one panel, or the whole full-screen map; keep it in the link; resize the map. */
	function setPanel(/** @type {'full' | 'options' | 'stats' | 'legend'} */ k, /** @type {boolean} */ v) {
		if (s.panels[k] === v) return;
		s.panels[k] = v;
		if (k === 'full' && v) s.sheetOpen = s.statsOpen = false;
		writeLink();
		// The panels sit over the map, so its size does not change; resize anyway, after the DOM has changed, so the
		// canvas always matches its box (a phone toolbar can move as well).
		tick().then(() => map?.resize());
		// the button pressed is gone: the focus goes to the one that undoes it
		if (k === 'stats') tick().then(() => { if (document.activeElement === document.body) /** @type {HTMLElement | null} */ (document.querySelector(v ? '.fold-stats, .fold-bar' : '.show-stats'))?.focus(); });
	}

	// ---- pages
	/** Go to another page of the site. `back`: the browser's Back or Forward goes there, to that step's choices (#148). */
	function go(v, back = /** @type {ReturnType<typeof mark> | null} */ (null)) {
		const step = !back && v !== s.view;
		if (step) history.replaceState(mark(), '', location.href);
		// Not after drawing for a chart page: that page keeps the dates and filters it had (#86).
		if (back) { if (CHART_VIEWS.includes(v)) s.c = back.c; }
		else if (s.view === 'map' && CHART_VIEWS.includes(v) && !drawFrom) carryToChart($state.snapshot(s.f), s.c);
		if (CHART_VIEWS.includes(v)) s.c.view = v;
		s.view = v;
		if (step) history.pushState(mark(), '', location.href); // one step for a page, none for a filter; writeLink() gives it its link
		s.turns++;
		delete s.failed.code; // a page that did not load is asked for again when it is opened again
		drawFrom = '';
		if (s.drawing) stopDrawing();
		if (v !== 'map') writeLink();
		else ensureMap().then(() => {
			// the drawn areas may have changed on the chart pages
			if (!mapStarted) startMap(); // opened on a chart link: the map starts now
			else if (s.f.geo === 'custom') { if (drawn.list.length) drawnChanged(); else setArea('citywide'); }
			for (const o of piles.all) o.refresh(); // a layer switched on just before leaving the map could not draw while away
			writeLink();
		});
		s.menuOpen = false;
		s.crash = null;
	}

	/** Open the page's link. @param {HTMLElement} box where the map goes */
	function open(box) {
		el = box;
		// A phone turned sideways is wide but short: the desktop bars overlapped there (QA, 2026-12-06),
		// so a screen under SHORT_PX tall gets the phone layout too.
		const mq = matchMedia(`(max-width: 767px), (max-height: ${SHORT_PX - 1}px)`);
		s.phone = mq.matches;
		mq.addEventListener('change', (e) => (s.phone = e.matches));
		// a phone, or a phone turned sideways (short), starts with the legend folded (#102)
		compact = s.phone || innerHeight < SHORT_PX;
		link = readLink(location, thisMonth(), compact);
		// from About: the other pages' choices too
		const kept = keptPlace()?.links ?? {}, other = (hash) => readLink({ hash, search: '' }, thisMonth(), compact);
		if (Object.values(kept).includes(location.search + location.hash)) {
			if (link.view === 'map') { const { c, drawn } = other(kept.trend); link = { ...link, c, drawn }; }
			else if (kept.map) link = { ...other(mapPlace = kept.map), view: link.view, c: link.c, drawn: link.drawn };
		}
		Object.assign(s, { view: link.view, f: link.f, c: link.c, panels: link.panels, top: link.top });
		drawn.list = link.drawn;
		// A link to another view on this page (a board's link, an edited address) only changes the hash, so the
		// browser does not load the page again. Load it, so the link opens what it names. writeLink() uses
		// replaceState, which does not fire this event. Back and Forward do: a step this load made only changes
		// the page (#148); any other opens from its link.
		addEventListener('popstate', ({ state }) => { if (state?.by === loadId && state.at !== s.view) go(state.at, state); });
		addEventListener('hashchange', () => { if (history.state?.by !== loadId) location.reload(); });
		start();
	}
	/** Read what the data covers, then show the numbers and the street map, whichever is ready first. */
	async function start() {
		const onMapPage = s.view === 'map', mapThere = onMapPage ? ensureMap() : null;
		let meta;
		try { meta = await getOne('meta.json'); }
		catch (e) { s.status = 'The crash data did not load.'; return fails('meta', s.status, start)(e); }
		s.minMonth = meta.min_month; s.maxMonth = meta.max_month; s.maxDate = meta.max_date.slice(0, 10);
		// The first days of a month have no crashes yet: the chart pages' own dates then end at the newest month that has some.
		// A date the link names stays.
		if (thisMonth() > s.maxMonth) for (const [k, v] of Object.entries(readLink(location, s.maxMonth).c)) if (/^p[12]/.test(k)) s.c[k] = v;
		ix.m = meta.intersections ?? null; // #65
		ix.b = meta.boundaries ?? null; // #82
		const clamp = (v) => (v < s.minMonth ? s.minMonth : v > s.maxMonth ? s.maxMonth : v);
		// Default like crashmapper.org: one month, last month (the current month is still filling in).
		const now = new Date(), prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
		const last = clamp(prev);
		s.f.startDate = link.start ? clamp(link.start) : last;
		s.f.endDate = link.end ? clamp(link.end) : last;
		if (s.f.startDate > s.f.endDate) s.f.endDate = s.f.startDate;
		ready = true;
		if (link.geo === 'custom' && drawn.list.length) s.f.geo = 'custom';
		else if (GEOS.includes(link.geo)) { s.f.geo = link.geo; s.f.identifier = link.geo === 'citywide' ? '' : link.id; }
		if (!onMapPage) return writeLink(); // the full link, as when the map loaded behind it
		refresh();
		await mapThere;
		startMap();
		map.once('idle', () => readAhead(last.slice(0, 4)).catch(() => {})); // after everything on screen; last month's year, also in January
	}

	return {
		s, pk: pk.s, sm: sm.s, ij: ij.s, get notes() { return notes; }, get loading() { return percent(s.loading.crashes); }, failsUntil, open, go, setPanel, toggle3d, writeLink, leave, refresh, download,
		pickArea, pickAddress, flyToIx, toggleTop, startDrawing: onMap(startDrawing), cancelDrawing, drawnChanged, renamed, drawForChart,
		zoomIn: () => map.zoomIn(), zoomOut: () => map.zoomOut(),
		toggleParking: onMap(pk.toggle), parkingTypes: pk.setType, toggleSummons: onMap(sm.toggle), summonsTypes: sm.setType, toggleDisks: onMap(ij.toggle)
	};
}
