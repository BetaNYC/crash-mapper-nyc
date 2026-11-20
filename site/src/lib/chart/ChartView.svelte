<script>
	import NavExtras from '../NavExtras.svelte';
	// The chart views' frame (nyc-crash-mapper-chart-view src/containers/App.jsx and
	// components/Sidebar): header, timeline, chart area and legend on the left; Chart Options on
	// the right. Trend, Vehicle, Compare and Rank render inside it.
	import { asset } from '$app/paths';
	import Timeline from './Timeline.svelte';
	import { loadChart, loadChartIx, loadBlame, run, citywideSQL, byGeoSQL, customSQL, typeFields, GEO_LABELS, REFERENCE_NAMES, typeDisplay, label } from './data.js';
	import { canonicalKey, matches, nextPicks, selectPrompt, typeName } from './names.js';
	import { setCustomArea } from '../custom.js';
	// A drawn area on the chart pages covers every month, so it loads every year (~100 MB).
	import { loadYears, yearsBetween } from '../db.js';

	/** @type {{ c: any, minMonth: string, maxMonth: string, logo: string, views: any[],
	 *   go: (v: string) => void, openModal: (t: string) => void, onstate: () => void, children?: any,
	 *   chart?: import('svelte').Snippet<[any]> }} */
	let { c, minMonth, maxMonth, logo, views, go, openModal, onstate, chart, ondraw } = $props();

	const VEH = [
		[['car', 'Car'], ['truck', 'Truck'], ['motorcycle', 'Motorcycle-Moped'], ['bicycle', 'Bicycle']],
		[['suv', 'Suv'], ['busvan', 'Bus-Van'], ['scooter', 'E-Bike-Scooter'], ['other', 'Other']]
	];
	const COLORS = { primary: '#FDB462', secondary: '#F08273', reference: '#AFE2CE' };

	let loading = $state(true);
	let entities = $state(/** @type {any[]} */ ([]));
	let citywide = $state(/** @type {any[]} */ ([]));
	let borough = $state(/** @type {any[]} */ ([]));
	let custom = $state(/** @type {any[]} */ ([]));
	let term = $state('');
	let seq = 0;

	async function fetchData() {
		const mine = ++seq;
		loading = true;
		await loadChart(asset('/data/chart.parquet'));
		if (c.geo === 'intersection') await loadChartIx(asset('/data/chart_ix.parquet'));
		const v = $state.snapshot(c.filterVehicle);
		const lngLats = $state.snapshot(c.lngLats);
		const [e, cw, b, cu] = await Promise.all([run(byGeoSQL(c.geo, v)), run(citywideSQL(v)), run(byGeoSQL('borough', v)),
			lngLats.length ? Promise.all([loadBlame(asset('/data/blame.parquet')), loadYears(asset('/data/'), yearsBetween(minMonth, maxMonth)).then(() => setCustomArea(lngLats))]).then(() => run(customSQL(v))) : []]);
		if (mine !== seq) return;
		entities = e; citywide = cw; borough = b; custom = cu;
		loading = false;
	}
	// refetch when the boundary type or the vehicle filter changes (App.jsx componentWillReceiveProps)
	$effect(() => {
		c.geo; JSON.stringify(c.filterVehicle); JSON.stringify(c.lngLats);
		fetchData();
	});

	let names = $derived([...new Set(entities.map((d) => d[c.geo]))].sort((a, b) => {
		const na = +(String(a).match(/(\d+)$/)?.[1] ?? NaN), nb = +(String(b).match(/(\d+)$/)?.[1] ?? NaN);
		const pa = String(a).replace(/\d+$/, ''), pb = String(b).replace(/\d+$/, '');
		return pa === pb && !isNaN(na) && !isNaN(nb) ? na - nb : String(a).localeCompare(String(b));
	}));
	// An area handed over from the map (its identifier, e.g. 101): find its chart name.
	$effect(() => {
		if (!c.pendingId || loading || !names.length) return;
		const id = c.pendingId.toLowerCase();
		const hit = names.find((n) => String(n).toLowerCase() === id || (c.geo !== 'intersection' && String(n).match(/(\d+)$/)?.[1] === id));
		if (hit) c.primary = hit;
		c.pendingId = '';
		onstate();
	});
	// A link made before #47 can name a split-off area ("Bronx, Community Board 401"): use the real one.
	$effect(() => {
		if (loading || !names.length) return;
		let changed = false;
		for (const which of ['primary', 'secondary']) {
			const k = canonicalKey(c.geo, c[which]);
			if (k !== c[which]) { c[which] = k; changed = true; }
		}
		if (changed) onstate();
	});
	// Matches the words shown, the full name, or a usual short form (searchText in names.js).
	let shown = $derived(term ? names.filter((n) => matches(c.geo, n, term)) : names);
	let fields = $derived(typeFields(c.filterType));
	let anyType = $derived(Object.values(c.filterType.injury).some(Boolean) || Object.values(c.filterType.fatality).some(Boolean));
	let refValues = $derived(c.reference === 'citywide' ? citywide : c.reference === 'custom' ? custom
		: borough.filter((d) => d.borough.toLowerCase() === c.reference));
	let ctx = $derived({
		loading, entities, citywide, borough, custom, hasCustom: c.lngLats.length > 2, fields, colors: COLORS, names,
		primary: c.primary ? entities.filter((d) => d[c.geo] === c.primary) : [],
		secondary: c.secondary ? entities.filter((d) => d[c.geo] === c.secondary) : [],
		reference: refValues, referenceName: REFERENCE_NAMES[c.reference] ?? c.reference, minMonth, maxMonth, toggle
	});

	/** toggleEntity, rule for rule */
	function toggle(key) {
		// CHANGED (#48): with two areas picked, a third replaces the second instead of doing nothing.
		Object.assign(c, nextPicks(c.primary, c.secondary, key));
		onstate();
	}
	function setGeo(g) {
		c.geo = g; c.primary = ''; c.secondary = ''; term = '';
		onstate();
	}
	function flip(group, t) { c.filterType[group][t] = !c.filterType[group][t]; onstate(); }
	function flipV(k) { c.filterVehicle[k] = !c.filterVehicle[k]; onstate(); }
</script>

<div class="chart-app">
	<div class="grid-left">
		<header class="header">
			<a class="logo-link" href="https://chekpeds.com" target="_blank" rel="noopener noreferrer"><img class="logo" src={logo} alt="CHEKPEDS logo" /></a>
			<h1 class="title">NYC Crash Mapper</h1>
			<ul class="menu">
				{#each views as [k, label]}
					<li><button class:active={c.view === k} onclick={() => go(k)}>{label}</button></li>
				{/each}
				<NavExtras {openModal} />
			</ul>
		</header>
		<div class="timeline-row">
			{#if c.view === 'rank'}
				{@render chart?.({ ...ctx, slot: 'controls' })}
			{:else}
				<Timeline {minMonth} {maxMonth} {c} onchange={onstate} />
			{/if}
		</div>
		<div class="detailchart">
			{#if loading}
				<p class="message"><span class="spinner"></span>Loading data...</p>
			{:else if !anyType}
				<p class="message">Select one or more crash filter types</p>
			{:else}
				{@render chart?.({ ...ctx, slot: 'main' })}
			{/if}
		</div>
		<footer class="legend">
			<div class="selections">
				{#if c.view !== 'rank'}
					<div class="entity"><i class="key line" style="background:{COLORS.reference}"></i><h6>{REFERENCE_NAMES[c.reference] ?? c.reference}</h6></div>
				{/if}
				{#each [['primary', c.primary], ['secondary', c.secondary]] as [which, key]}
					<div class="entity">
						<i class="key {c.view === 'trend' ? 'line' : 'square'}" style="background:{COLORS[which]}"></i>
						<h6>{label(c.geo, key) || selectPrompt(c.geo)}</h6>
						{#if key}<button class="deselect" aria-label="Remove {key}" onclick={() => { c[which] = ''; onstate(); }}>×</button>{/if}
					</div>
				{/each}
			</div>
			{#if c.view === 'compare' || c.view === 'vehicle'}
				{@render chart?.({ ...ctx, slot: 'legend' })}
			{:else}
				<p class="credits">Lily Auchincloss Foundation · GreenInfo Network</p>
			{/if}
		</footer>
	</div>

	<aside class="sidebar" aria-label="Chart Options">
		<h6 class="opt-title">Chart Options</h6>
		<details open>
			<summary>Filter By Crash Type</summary>
			<div class="cols">
				<ul>{#each ['cyclist', 'motorist', 'pedestrian'] as t}<li><button class:active={c.filterType.fatality[t]} onclick={() => flip('fatality', t)}>{t} Fatality</button></li>{/each}</ul>
				<ul>{#each ['cyclist', 'motorist', 'pedestrian'] as t}<li><button class:active={c.filterType.injury[t]} onclick={() => flip('injury', t)}>{t} Injury</button></li>{/each}</ul>
			</div>
		</details>
		<details open>
			<summary>Filter By Vehicle Type Involved</summary>
			<div class="cols">
				{#each VEH as col}<ul>{#each col as [k, label]}<li><button class:active={c.filterVehicle[k]} onclick={() => flipV(k)}>{label}</button></li>{/each}</ul>{/each}
			</div>
		</details>
		<details open>
			<summary>Custom Area</summary>
			<div class="custom-btns">
				<button class:active={c.lngLats.length > 2} onclick={ondraw}>{c.lngLats.length > 2 ? 'Draw Again' : 'Draw Area'}</button>
				{#if c.lngLats.length > 2}<button onclick={() => { c.lngLats = []; if (c.reference === 'custom') c.reference = 'citywide'; onstate(); }}>Remove Area</button>{/if}
			</div>
		</details>
		<details open>
			<summary>Filter By Boundary</summary>
			<select value={c.geo} onchange={(e) => setGeo(e.currentTarget.value)}>
				{#each GEO_LABELS as [k, label]}<option value={k}>{label}</option>{/each}
			</select>
		</details>
		<div class="areas">
			<h6 class="sec">Select Areas (Up to Two)</h6>
			{#if c.primary && c.secondary}<p class="pick-note">Picking another area replaces {label(c.geo, c.secondary)}.</p>{/if}
			<input type="search" placeholder="Search {typeName(c.geo, true)}" bind:value={term} />
			<ul class="list">
				{#each shown as n}
					<li><button class:active={n === c.primary || n === c.secondary} onclick={() => toggle(n)}>{label(c.geo, n)}</button></li>
				{/each}
			</ul>
		</div>
	</aside>
</div>

<style>
	/* nyc-crash-mapper-chart-view scss/_variables.scss, components/_app.scss */
	.chart-app { position: fixed; inset: 0; z-index: 10; display: grid; grid-template-columns: minmax(0, 1fr) 300px; grid-template-rows: minmax(0, 1fr); gap: 2px;
		background: #989898; color: var(--off-white); font-family: var(--roboto); }
	.grid-left { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: 55px 100px minmax(0, 1fr) 65px; overflow: hidden; background: #3d3d3d; min-width: 0; min-height: 0; }
	.header { display: flex; align-items: center; gap: 10px; padding: 0 20px; min-width: 0; background: #f6f5f6; border-bottom: 2px solid #989898; }
	.logo { width: 33px; height: 33px; display: block; }
	.title { font-size: clamp(16px, 1.9vw, 26px); font-weight: 400; color: rgba(23, 131, 143, .8); text-transform: uppercase; white-space: nowrap; margin: 0; }
	.menu { display: flex; list-style: none; margin: 0 0 0 clamp(4px, 1.4vw, 20px); padding: 0; gap: 4px; flex: 0 0 auto; }
	.menu button { border: 0; background: none; padding: 0 10px; font: 400 14px var(--roboto); color: rgba(23, 131, 143, .9); cursor: pointer; height: auto; }
	.menu button.active { font-weight: 700; background: none; color: rgba(23, 131, 143, .9); }
	.menu button:hover { background: none; color: var(--marine); }
	/* Narrow windows: as on the map page, the title words give way so the menu fits (#46). */
	@media (max-width: 1180px) {
		.header .title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
	}
	.timeline-row { border-bottom: 2px solid #989898; min-width: 0; }
	.detailchart { position: relative; overflow: auto; min-height: 0; }
	.message { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); font-size: 22px; margin: 0; display: flex; gap: 12px; align-items: center; }
	.spinner { width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--yellow-orange); border-right-color: transparent; animation: spin 1s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	.legend { display: flex; justify-content: space-between; align-items: center; padding: 10px 20px; border-top: 2px solid #989898; gap: 10px; min-width: 0; }
	.selections { display: flex; align-items: center; gap: 10px; min-width: 0; overflow: hidden; }
	.entity { display: flex; align-items: center; gap: 6px; padding: 5px; }
	.entity h6 { margin: 0; font-size: 13px; text-transform: uppercase; font-weight: 500; white-space: nowrap; }
	.key { display: inline-block; width: 15px; flex: 0 0 15px; }
	.key.line { height: 3px; }
	.key.square { height: 15px; }
	.deselect { border: 0; background: none; color: var(--off-white); font-size: 18px; cursor: pointer; padding: 0 4px; }
	.credits { margin: 0; font-size: 12px; letter-spacing: 1px; text-transform: uppercase; opacity: .85; white-space: nowrap; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }

	.sidebar { background: #3d3d3d; padding: 10px 10px 10px 20px; overflow-y: auto; display: flex; flex-direction: column; min-height: 0; }
	.opt-title { text-transform: uppercase; font-weight: 500; font-size: 14px; margin: 0; padding: 8px 0 12px; border-bottom: 1px solid var(--off-white); }
	details { border-bottom: 1px solid var(--off-white); padding: 0 0 12px; }
	summary { list-style: none; display: flex; justify-content: space-between; cursor: pointer; text-transform: uppercase; font-weight: 500;
		font-size: 14px; padding: 14px 6px 10px 0; }
	summary::-webkit-details-marker { display: none; }
	summary::after { content: '+'; }
	details[open] summary::after { content: '–'; }
	.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
	ul { list-style: none; margin: 0; padding: 0; }
	.cols li { margin-bottom: 10px; }
	button { height: 25px; line-height: 25px; background: var(--off-white); border: 0; border-radius: 4px; color: var(--marine-light);
		padding: 0 10px; text-align: left; text-transform: capitalize; letter-spacing: .5px; font: 500 11px var(--roboto); cursor: pointer; width: 100%; }
	button:hover:not(:disabled) { background: var(--btn-hover); color: var(--marine); }
	button.active { background: var(--yellow-orange); color: var(--marine); }
	button:disabled { opacity: .5; cursor: not-allowed; width: 125px; }
	.custom-btns { display: flex; gap: 10px; }
	.custom-btns button { width: 125px; }
	select { height: 25px; background: var(--off-white); color: var(--marine-light); border: 0; font: 500 12px var(--roboto); padding: 0 4px; width: 135px; }
	.areas { display: flex; flex-direction: column; min-height: 220px; flex: 1; }
	.sec { text-transform: uppercase; font-weight: 500; font-size: 14px; margin: 14px 0 10px; }
	.pick-note { font-size: 13px; margin: -4px 0 8px; opacity: 0.85; }
	input[type='search'] { height: 25px; border: 0; background: var(--off-white); color: #333; padding: 0 10px; font: 13px var(--roboto); margin-right: 10px; }
	.list { overflow-y: auto; flex: 1; margin-top: 10px; padding-bottom: 20px; }
	.list li { margin: 0 10px 5px 0; }
	.list button { background: none; color: var(--off-white); font-size: 12px; height: auto; line-height: 1.4; padding: 5px 5px 5px 10px; }
	.list button:hover { background: var(--btn-hover); color: var(--marine-light); }
	.list button.active { background: var(--yellow-orange); color: var(--marine); }
</style>
