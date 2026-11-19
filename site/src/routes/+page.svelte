<script>
	import { onMount } from 'svelte';
	import * as maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	// MapLibre 6 runs its worker as a separate module; same fix as SLAM-v2's map page.
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { asset } from '$app/paths';
	import { connect, query } from '#lib/db.js';
	import * as S from '#lib/sql.js';
	import Filters from '#lib/Filters.svelte';
	import Stats from '#lib/Stats.svelte';

	maplibregl.setWorkerUrl(workerUrl);

	// Same colors and size steps as nyc-crash-mapper/src/constants/cartocss.js
	const FATALITY = '#f03b20';
	const INJURY = '#fd8d3c';
	const NONE = '#fecc5c';
	const VIEWS = [
		['map', 'Map', true], ['trend', 'Trend', true], ['vehicle', 'Vehicle', false],
		['compare', 'Compare', false], ['rank', 'Rank', false]
	];

	let f = $state({
		startDate: '', endDate: '', geo: 'citywide', identifier: '',
		filterType: {
			injury: { cyclist: false, motorist: false, pedestrian: false },
			fatality: { cyclist: false, motorist: false, pedestrian: false },
			noInjuryFatality: false
		},
		filterVehicle: { car: false, truck: false, motorcycle: false, bicycle: false, suv: false, busvan: false, scooter: false, other: false }
	});
	let status = $state('Loading three years of crashes…');
	let minMonth = $state(''), maxMonth = $state(''), maxDate = $state('');
	let identifiers = $state(/** @type {string[]} */ ([]));
	let stats = $state(/** @type {any} */ (null));
	let factors = $state(/** @type {any[]} */ ([]));
	let trend = $state(/** @type {any[]} */ ([]));
	let picked = $state(/** @type {any} */ (null));
	let crash = $state(/** @type {any} */ (null)); // tapped dot, phone card
	let view = $state('map');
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

	async function refresh() {
		if (!ready) return;
		const t0 = performance.now();
		const p = params();
		const [rows, st, fx, tr] = await Promise.all([
			query(S.mapSQL(p)), query(S.statsSQL(p)), query(S.factorsSQL(p)), query(S.trendSQL(p))
		]);
		stats = st[0]; factors = fx; trend = tr;
		/** @type {maplibregl.GeoJSONSource} */ (map.getSource('crashes')).setData({
			type: 'FeatureCollection',
			features: rows.map((r) => ({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: [r.longitude, r.latitude] },
				properties: {
					...r,
					color: (r.persons_killed > 0 || r.cyclist_killed > 0 || r.pedestrian_killed > 0 || r.motorist_killed > 0) ? FATALITY
						: (r.persons_injured > 0 || r.cyclist_injured > 0 || r.pedestrian_injured > 0 || r.motorist_injured > 0) ? INJURY : NONE
				}
			}))
		});
		ms = Math.round(performance.now() - t0);
		status = `${rows.length.toLocaleString()} locations`;
	}

	/** Set the boundary type, and optionally one area of it. */
	async function setArea(geo, id = '') {
		const src = /** @type {maplibregl.GeoJSONSource} */ (map.getSource('area'));
		if (geo !== f.geo || !identifiers.length) {
			f.geo = geo;
			if (geo === 'citywide') {
				identifiers = [];
				src.setData({ type: 'FeatureCollection', features: [] });
			} else {
				const fc = await (await fetch(asset(`/data/boundaries/${geo}.geojson`))).json();
				identifiers = fc.features.map((x) => x.properties.identifier)
					.sort((a, b) => (isNaN(a) || isNaN(b) ? a.localeCompare(b) : a - b));
				src.setData(fc);
				areaFC = fc;
			}
		}
		f.identifier = id;
		map.setFilter('area-selected', ['==', ['get', 'identifier'], id || '__none__']);
		const feat = id && areaFC?.features.find((x) => String(x.properties.identifier) === id);
		if (feat) map.fitBounds(bbox(feat.geometry), { padding: phone ? 30 : 80, duration: 600 });
		refresh();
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

	function pickArea(geo, id) {
		setArea(geo, id);
		if (phone && id) sheetOpen = false;
	}

	function crashHTML(p) {
		const loc = [p.on_street_name, p.cross_street_name].filter(Boolean).join(' & ') || 'Unknown street';
		return `<div class="pop"><strong>${loc}</strong><p>${p.total_crashes} crash${p.total_crashes === 1 ? '' : 'es'}</p>
		<table><tr><th></th><th>Injured</th><th>Killed</th></tr>
		<tr><td>Cyclist</td><td>${p.cyclist_injured}</td><td>${p.cyclist_killed}</td></tr>
		<tr><td>Pedestrian</td><td>${p.pedestrian_injured}</td><td>${p.pedestrian_killed}</td></tr>
		<tr><td>Motorist</td><td>${p.motorist_injured}</td><td>${p.motorist_killed}</td></tr>
		<tr><td>Unknown</td><td>${p.other_injured}</td><td>${p.other_killed}</td></tr></table></div>`;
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
		view = v;
		menuOpen = false;
		crash = null;
	}

	onMount(() => {
		const mq = matchMedia('(max-width: 767px)');
		phone = mq.matches;
		mq.addEventListener('change', (e) => (phone = e.matches));

		map = new maplibregl.Map({
			container: mapEl,
			// Light gray basemap, the open stand-in for CARTO light_all. Self-hosted Protomaps later.
			style: 'https://tiles.openfreemap.org/styles/positron',
			center: [-73.96, 40.71],
			zoom: phone ? 10 : 10.5,
			attributionControl: { compact: true }
		});
		map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
		map.on('load', async () => {
			map.addSource('area', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
			map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#000', 'fill-opacity': 0.02 } });
			map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#666', 'line-width': 1 } });
			map.addLayer({ id: 'area-selected', type: 'line', source: 'area', paint: { 'line-color': '#111', 'line-width': 3 }, filter: ['==', 'identifier', '__none__'] });
			map.addSource('crashes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
			map.addLayer({
				id: 'crashes', type: 'circle', source: 'crashes',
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
			// Taps get a bigger target on phones: look 12px around the finger.
			map.on('click', (e) => {
				const pad = phone ? 12 : 3;
				const hits = map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: ['crashes'] });
				if (hits.length) {
					const p = hits[hits.length - 1].properties;
					if (phone) crash = p;
					else new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(e.lngLat).setHTML(crashHTML(p)).addTo(map);
					return;
				}
				crash = null;
				const area = map.queryRenderedFeatures(e.point, { layers: ['area-fill'] })[0];
				if (area) {
					const id = String(area.properties.identifier);
					setArea(f.geo, f.identifier === id ? '' : id);
				}
			});
			for (const l of ['crashes', 'area-fill']) {
				map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
				map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
			}

			await connect(asset('/data/crashes.parquet'));
			const [r] = await query(S.monthRangeSQL);
			minMonth = r.min; maxMonth = r.max; maxDate = new Date(Number(r.max_date)).toISOString().slice(0, 10);
			// Default like the original: the latest 12 months
			const [y, m] = maxMonth.split('-').map(Number);
			const s = new Date(Date.UTC(y, m - 12, 1));
			f.startDate = `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, '0')}`;
			f.endDate = maxMonth;
			ready = true;
			refresh();
		});
	});

	let trendMax = $derived(Math.max(1, ...trend.map((t) => t.total_crashes)));
	let note = $derived(`${status} · ${ms} ms in your browser, no server`);
</script>

<svelte:head><title>NYC Crash Mapper (open source prototype)</title></svelte:head>

<div class="app" class:phone>
	<header class="appbar">
		<button class="iconbtn menu-btn" aria-label="Menu" aria-expanded={menuOpen} onclick={() => (menuOpen = true)}>☰</button>
		<span class="logo" aria-hidden="true"><i></i></span>
		<h1 class="apptitle">NYC Crash Mapper</h1>
		<nav class="desk-nav" aria-label="Views">
			{#each VIEWS as [k, label, built]}
				<button class:active={view === k} disabled={!built} title={built ? '' : 'Not in this prototype yet'} onclick={() => go(k)}>{label}</button>
			{/each}
		</nav>
	</header>

	<div class="map" bind:this={mapEl}></div>

	<!-- Desktop: Map Options on the left, stats on the right -->
	{#if !phone}
		<aside class="panel options" aria-label="Map Options">
			<h2 class="panel-title">Map Options</h2>
			<Filters {f} {identifiers} {minMonth} {maxMonth} {maxDate} {picked}
				onchange={refresh} onarea={pickArea} {onpick} ondownload={download} />
		</aside>
		<aside class="panel stats" aria-label="Stats">
			{#if stats}<Stats {stats} {factors} startDate={f.startDate} endDate={f.endDate} {note} />{:else}<p>{status}</p>{/if}
		</aside>
	{/if}

	<!-- Phone: stats bar, Map Options button, sheets -->
	{#if phone && view === 'map'}
		{#if crash}
			<section class="crash-card" aria-label="Crash details">
				<div class="ph">
					<h6>{[crash.on_street_name, crash.cross_street_name].filter(Boolean).join(' & ') || 'Unknown street'}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (crash = null)}>✕</button>
				</div>
				<p class="sub">{crash.total_crashes} crash{crash.total_crashes === 1 ? '' : 'es'} at this spot</p>
				<dl>
					<dt>Injured</dt><dd>{crash.persons_injured}</dd><dt>Killed</dt><dd>{crash.persons_killed}</dd>
					<dt>Pedestrians</dt><dd>{crash.pedestrian_injured} inj · {crash.pedestrian_killed} killed</dd>
					<dt>Cyclists</dt><dd>{crash.cyclist_injured} inj · {crash.cyclist_killed} killed</dd>
					<dt>Motorists</dt><dd>{crash.motorist_injured} inj · {crash.motorist_killed} killed</dd>
				</dl>
			</section>
		{:else}
			<button class="fab" onclick={() => (sheetOpen = true)}>⚲ Map Options</button>
			<button class="statsbar" aria-expanded={statsOpen} onclick={() => (statsOpen = true)}>
				{#if stats}
					<span class="txt">
						<span class="t1">From {f.startDate} – {f.endDate}</span>
						<span class="t2">{n(stats.total_crashes)} Total Crashes</span>
						<span class="t3">Fatalities {n(stats.persons_killed)} · Injuries {n(stats.persons_injured)}</span>
					</span>
					<span class="chev" aria-hidden="true">▲</span>
				{:else}<span class="txt">{status}</span>{/if}
			</button>
		{/if}
	{/if}

	{#if phone && (sheetOpen || statsOpen || menuOpen)}
		<button class="scrim" aria-label="Close" onclick={() => { sheetOpen = statsOpen = menuOpen = false; }}></button>
	{/if}

	{#if phone && sheetOpen}
		<section class="sheet" aria-label="Map Options">
			<div class="grab"></div>
			<div class="sheet-head"><h2>Map Options</h2><button class="iconbtn light" aria-label="Close" onclick={() => (sheetOpen = false)}>✕</button></div>
			<div class="sheet-body">
				<Filters {f} {identifiers} {minMonth} {maxMonth} {maxDate} {picked} folded
					onchange={refresh} onarea={pickArea} {onpick} ondownload={download} />
			</div>
		</section>
	{/if}

	{#if phone && statsOpen && stats}
		<section class="sheet" aria-label="Stats">
			<div class="grab"></div>
			<div class="sheet-head"><h2>Stats</h2><button class="iconbtn light" aria-label="Close" onclick={() => (statsOpen = false)}>✕</button></div>
			<div class="sheet-body"><Stats {stats} {factors} startDate={f.startDate} endDate={f.endDate} {note} /></div>
		</section>
	{/if}

	{#if phone && menuOpen}
		<nav class="drawer" aria-label="Menu">
			<div class="dhead">
				<button class="iconbtn" aria-label="Close menu" onclick={() => (menuOpen = false)}>✕</button>
				<span class="logo" aria-hidden="true"><i></i></span><span class="apptitle small">NYC Crash Mapper</span>
			</div>
			<ul>
				{#each VIEWS as [k, label, built]}
					<li><button class:active={view === k} disabled={!built} onclick={() => go(k)}>{label}{#if !built}<small>not in prototype yet</small>{/if}</button></li>
				{/each}
				<li class="sep"></li>
				<li><button disabled>About<small>not in prototype yet</small></button></li>
				<li><button disabled>Help<small>not in prototype yet</small></button></li>
			</ul>
		</nav>
	{/if}

	{#if view === 'trend'}
		<section class="trend">
			<h5>Trend</h5>
			<h6>Crashes per month · same filters as the map</h6>
			{#if phone}<button class="fbtn" onclick={() => (sheetOpen = true)}>Map Options</button>{/if}
			<svg viewBox="0 0 {Math.max(trend.length, 1) * 20} 200" preserveAspectRatio="none" role="img" aria-label="Crashes per month">
				{#each trend as t, i}
					<rect x={i * 20 + 2} y={200 - (t.total_crashes / trendMax) * 190} width="16" height={(t.total_crashes / trendMax) * 190} fill="#fd8d3c"><title>{t.year}-{String(t.month).padStart(2, '0')}: {n(t.total_crashes)}</title></rect>
				{/each}
			</svg>
			<div class="tablewrap">
				<table>
					<thead><tr><th>Month</th><th>Crashes</th><th>Injured</th><th>Killed</th><th>Ped inj.</th><th>Ped killed</th><th>Cyc inj.</th><th>Cyc killed</th></tr></thead>
					<tbody>
						{#each [...trend].reverse() as t}
							<tr><td>{t.year}-{String(t.month).padStart(2, '0')}</td><td>{n(t.total_crashes)}</td><td>{n(t.persons_injured)}</td><td>{n(t.persons_killed)}</td><td>{n(t.pedestrian_injured)}</td><td>{n(t.pedestrian_killed)}</td><td>{n(t.cyclist_injured)}</td><td>{n(t.cyclist_killed)}</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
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

	/* header */
	.appbar { position: absolute; top: 10px; left: 10px; z-index: 5; display: flex; align-items: center; gap: 10px;
		height: 52px; padding: 0 12px 0 8px; background: rgba(250, 250, 250, .96); box-shadow: 0 1px 4px rgba(0, 0, 0, .3); }
	.logo { width: 30px; height: 30px; flex: 0 0 30px; background: #1b1b1b; border-radius: 2px; display: grid; place-items: center; }
	.logo i { display: block; width: 12px; height: 18px; border-left: 3px solid #9ab; border-top: 3px solid #9ab; transform: skewX(-8deg); }
	.apptitle { font-size: 19px; font-weight: 400; color: var(--title); text-transform: uppercase; white-space: nowrap; }
	.apptitle.small { font-size: 15px; }
	.app:not(.phone) .menu-btn { display: none; }
	.desk-nav { display: flex; gap: 2px; margin-left: 8px; }
	.desk-nav button { border: 0; background: none; font: 500 13px var(--roboto); color: var(--marine); text-transform: uppercase; padding: 8px 10px; cursor: pointer; min-height: 40px; }
	.desk-nav button.active { border-bottom: 3px solid var(--yellow-orange); }
	.desk-nav button:disabled { color: #aaa; cursor: not-allowed; }
	.iconbtn { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: transparent;
		border-radius: 6px; color: var(--marine); font-size: 22px; padding: 0; cursor: pointer; }
	.iconbtn.light { color: var(--off-white); font-size: 18px; }

	/* desktop panels */
	.panel { position: absolute; z-index: 3; background: var(--ui-grey); overflow: auto; font-size: 13.5px; padding: 6px 16px 16px; }
	.options { top: 72px; left: 10px; bottom: 10px; width: 320px; }
	.stats { top: 10px; right: 60px; width: 340px; max-height: calc(100% - 20px); }
	.panel-title { font-size: 15px; font-weight: 500; text-transform: uppercase; padding: 10px 0; border-bottom: 1px solid var(--off-white); }
	:global(.maplibregl-ctrl-top-right) { top: 0; }

	/* trend */
	.trend { position: absolute; z-index: 4; top: 72px; left: 340px; right: 410px; bottom: 10px; background: var(--ui-grey); padding: 14px 16px; overflow: auto; }
	.trend h5 { font-size: 22px; font-weight: 400; }
	.trend h6 { font-size: 13px; font-weight: 500; text-transform: uppercase; margin: 4px 0 10px; }
	.trend svg { width: 100%; height: 200px; background: rgba(255, 255, 255, .06); display: block; }
	.tablewrap { overflow-x: auto; }
	.trend table { border-collapse: collapse; font-size: 12.5px; width: 100%; margin-top: 10px; }
	.trend td, .trend th { border-bottom: 1px solid #666; padding: 4px 6px; text-align: right; white-space: nowrap; }
	.fbtn { min-height: 44px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine-light); font: 500 14px var(--roboto); padding: 0 14px; cursor: pointer; margin-bottom: 10px; }

	:global(.pop table) { font-size: 12px; border-collapse: collapse; }
	:global(.pop td), :global(.pop th) { padding: 1px 6px; text-align: right; }
	:global(.pop p) { margin: 2px 0 6px; }
	:global(.maplibregl-popup-content) { color: #222; }

	/* ===== phone (approved mockups 2026-11-18) ===== */
	.phone .appbar { top: 0; left: 0; right: 0; height: 56px; gap: 8px; padding: 0 8px; border-bottom: 1px solid #d8d8d8; box-shadow: none; }
	.phone .menu-btn { display: grid; }
	.phone .desk-nav { display: none; }
	.phone .apptitle { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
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
	.sheet { position: absolute; left: 0; right: 0; bottom: 0; max-height: 88%; z-index: 9; background: var(--ui-grey); border-radius: 16px 16px 0 0;
		display: flex; flex-direction: column; box-shadow: 0 -4px 14px rgba(0, 0, 0, .35); }
	.grab { width: 40px; height: 5px; border-radius: 3px; background: #888; margin: 8px auto 2px; flex: 0 0 auto; }
	.sheet-head { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 0 16px; min-height: 48px; border-bottom: 1px solid var(--off-white); }
	.sheet-head h2 { font-size: 15px; font-weight: 500; text-transform: uppercase; }
	.sheet-body { overflow-y: auto; overflow-x: hidden; padding: 0 16px 24px; }
	.drawer { position: absolute; top: 0; bottom: 0; left: 0; width: min(280px, 84%); background: #fafafa; z-index: 8; box-shadow: 2px 0 12px rgba(0, 0, 0, .4); }
	.dhead { height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 1px solid #ddd; }
	.drawer ul { list-style: none; margin: 0; padding: 8px 0; }
	.drawer li button { display: flex; flex-direction: column; justify-content: center; width: 100%; min-height: 52px; padding: 0 20px; border: 0;
		border-left: 4px solid transparent; background: none; text-align: left; color: var(--title); font: 17px var(--roboto); cursor: pointer; }
	.drawer li button.active { font-weight: 700; color: var(--marine); border-left-color: var(--yellow-orange); background: #fff6d9; }
	.drawer li button:disabled { color: #999; cursor: default; }
	.drawer small { font-size: 11.5px; color: #888; }
	.drawer .sep { height: 1px; background: #e2e2e2; margin: 6px 16px; }
	.crash-card { position: absolute; left: 10px; right: 10px; bottom: 12px; z-index: 9; background: var(--ui-grey); border-radius: 12px; padding: 6px 6px 14px 14px; box-shadow: 0 4px 16px rgba(0, 0, 0, .4); }
	.crash-card .ph { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.crash-card h6 { font-size: 15px; font-weight: 700; }
	.crash-card .sub { font-size: 13px; margin: 0 0 8px; opacity: .9; }
	.crash-card dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0 8px 0 0; font-size: 14px; }
	.crash-card dt { text-transform: uppercase; font-size: 11.5px; opacity: .8; align-self: center; }
	.crash-card dd { margin: 0; font-weight: 500; }
	.phone .trend { top: 56px; left: 0; right: 0; bottom: 0; padding: 12px 14px 40px; background: var(--grey); }
</style>
