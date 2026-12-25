<script>
	import NavExtras from '../NavExtras.svelte';
	import { ixWords } from '../ixlist.js';
	import { ix } from '../ixstate.svelte.js';
	// The chart views' frame (nyc-crash-mapper-chart-view src/containers/App.jsx and
	// components/Sidebar): header, timeline, chart area and legend on the left; Chart Options on
	// the right. Trend, Vehicle, Compare and Rank render inside it.
	// Phones (#30): the same pages in one column, with the phone app bar on top and Chart Options
	// in a slide-up sheet, as Map Options is on the map page.
	import { asset } from '$app/paths';
	import Sheet from '../Sheet.svelte';
	import Timeline from './Timeline.svelte';
	import { loadChart, loadChartIx, loadBlame, run, citywideSQL, byGeoSQL, customSQL, typeFields, TYPES, GEO_LABELS, REFERENCE_NAMES, typeDisplay, label } from './data.js';
	import { canonicalKey, nextPicks, selectPrompt, areaHint } from './names.js';
	import AreaCombo from '../AreaCombo.svelte';
	import { pickPrompt } from '../combo.js';
	import DrawnAreas from '../DrawnAreas.svelte';
	import { drawn } from '../drawn.svelte.js';
	import { areaName } from '../drawn.js';
	import { setCustomArea } from '../custom.js';
	// A drawn area on the chart pages covers every month, so it loads every year (~100 MB).
	import { loadYears, yearsBetween } from '../db.js';

	/** @type {{ c: any, minMonth: string, maxMonth: string, logo: string, views: any[], phone?: boolean,
	 *   go: (v: string) => void, openModal: (t: string) => void, onstate: () => void, onmenu?: () => void,
	 *   children?: any, chart?: import('svelte').Snippet<[any]>, ondraw: (i: number) => void }} */
	let { c, minMonth, maxMonth, logo, views, phone = false, go, openModal, onstate, onmenu, chart, ondraw } = $props();
	let optionsOpen = $state(false);
	let legendH = $state(65);

	const VEH = [
		[['car', 'Car'], ['truck', 'Truck'], ['motorcycle', 'Motorcycle-Moped'], ['bicycle', 'Bicycle']],
		[['suv', 'Suv'], ['busvan', 'Bus-Van'], ['scooter', 'E-Bike-Scooter'], ['other', 'Other']]
	];
	const COLORS = { primary: '#FDB462', secondary: '#F08273', reference: '#AFE2CE', drawn: ['#80B1D3', '#FCCDE5'] };

	let loading = $state(true);
	let entities = $state(/** @type {any[]} */ ([]));
	let citywide = $state(/** @type {any[]} */ ([]));
	let borough = $state(/** @type {any[]} */ ([]));
	let custom = $state(/** @type {any[][]} */ ([])); // one list of months per drawn area
	let seq = 0;

	async function fetchData() {
		const mine = ++seq;
		loading = true;
		await loadChart(asset('/data/chart.parquet'));
		if (c.geo === 'intersection') await loadChartIx(asset('/data/chart_ix.parquet'));
		const v = $state.snapshot(c.filterVehicle);
		const rings = countDrawn ? $state.snapshot(drawn.list).map((a) => a.ring) : [];
		const [e, cw, b, cu] = await Promise.all([run(byGeoSQL(c.geo, v)), run(citywideSQL(v)), run(byGeoSQL('borough', v)),
			rings.length ? Promise.all([loadBlame(asset('/data/blame.parquet')), loadYears(asset('/data/'), yearsBetween(minMonth, maxMonth)).then(() => setCustomArea(rings))])
				.then(() => Promise.all(rings.map((_, i) => run(customSQL(v, i))))) : []]);
		if (mine !== seq) return;
		entities = e; citywide = cw; borough = b; custom = cu;
		loading = false;
	}
	// Rank lists a drawn area's intersections from a small file (#124), so it does not load every year.
	let countDrawn = $derived(drawn.list.length > 0 && c.view !== 'rank');
	let rings = $derived(countDrawn ? JSON.stringify(drawn.list.map((a) => a.ring)) : ''); // not the names
	// refetch when the boundary type or the vehicle filter changes (App.jsx componentWillReceiveProps)
	$effect(() => {
		c.geo; JSON.stringify(c.filterVehicle); rings;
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
		if (c.secondary && c.secondary === c.primary) { c.secondary = ''; changed = true; }
		if (changed) onstate();
	});
	/** What the box offers (#126): every area not picked yet. */
	let choices = $derived(names.filter((n) => n !== c.primary && n !== c.secondary).map((n) => ({ id: n, label: label(c.geo, n) })));
	let fields = $derived(typeFields(c.filterType));
	let anyType = $derived(Object.values(c.filterType.injury).some(Boolean) || Object.values(c.filterType.fatality).some(Boolean));
	let refValues = $derived(c.reference === 'citywide' ? citywide : borough.filter((d) => d.borough.toLowerCase() === c.reference));
	let ctx = $derived({
		loading, entities, citywide, borough, fields,
		drawn: drawn.list.map((_, i) => ({ name: areaName(drawn.list, i), color: COLORS.drawn[i], rows: custom[i] ?? [] })), colors: COLORS, names,
		primary: c.primary ? entities.filter((d) => d[c.geo] === c.primary) : [],
		secondary: c.secondary ? entities.filter((d) => d[c.geo] === c.secondary) : [],
		reference: refValues, referenceName: REFERENCE_NAMES[c.reference] ?? c.reference, minMonth, maxMonth, toggle,
		covered: phone && optionsOpen
	});

	/** toggleEntity, rule for rule */
	function toggle(key) {
		// CHANGED (#48): with two areas picked, a third replaces the second instead of doing nothing.
		Object.assign(c, nextPicks(c.primary, c.secondary, key));
		onstate();
	}
	function setGeo(g) {
		c.geo = g; c.primary = ''; c.secondary = '';
		onstate();
	}
	function flip(group, t) { c.filterType[group][t] = !c.filterType[group][t]; onstate(); }
	function flipV(k) { c.filterVehicle[k] = !c.filterVehicle[k]; onstate(); }
</script>

{#snippet options()}
	{#if c.geo === 'intersection' && ixWords(ix.m)}
		{@const w = ixWords(ix.m)}
		<!-- #65 -->
		<p class="ix-note">Intersections: the 500 with the most crashes that injured or killed someone, {w.start} to {w.end} (list built
			{w.built}). The charts count crashes for the dates you choose.</p>
	{/if}
	<details open={!phone}>
		<summary>Filter By Crash Type</summary>
		<div class="cols">
			<ul>{#each TYPES as t}<li><button class:active={c.filterType.fatality[t]} onclick={() => flip('fatality', t)}>{t} Fatality</button></li>{/each}</ul>
			<ul>{#each TYPES as t}<li><button class:active={c.filterType.injury[t]} onclick={() => flip('injury', t)}>{t} Injury</button></li>{/each}</ul>
		</div>
	</details>
	<details open={!phone}>
		<summary>Filter By Vehicle Type Involved</summary>
		<div class="cols">
			{#each VEH as col}<ul>{#each col as [k, label]}<li><button class:active={c.filterVehicle[k]} onclick={() => flipV(k)}>{label}</button></li>{/each}</ul>{/each}
		</div>
	</details>
	<details open={!phone}>
		<summary>Your Own Areas (Up to Two)</summary>
		<DrawnAreas {ondraw} onchange={onstate} onrename={onstate} />
	</details>
	<details open>
		<summary>Filter By Boundary</summary>
		<select aria-label="Boundary" value={c.geo} onchange={(e) => setGeo(e.currentTarget.value)}>
			{#each GEO_LABELS as [k, label]}<option value={k}>{label}</option>{/each}
		</select>
	</details>
	<div class="areas">
		<h6 class="sec">Select Areas (Up to Two)</h6>
		{#if areaHint(c.view, c.geo)}<p class="pick-note">{areaHint(c.view, c.geo)}</p>{/if}
		{#if c.primary || c.secondary}
			<ul class="chips">
				{#each [c.primary, c.secondary].filter(Boolean) as n (n)}
					<li>{label(c.geo, n)}<button aria-label="Remove {label(c.geo, n)}" onclick={() => toggle(n)}>×</button></li>
				{/each}
			</ul>
		{/if}
		{#if c.primary && c.secondary}<p class="pick-note">Picking another area replaces {label(c.geo, c.secondary)}.</p>{/if}
		<!-- #126: the map's own box; each pick adds an area -->
		<AreaCombo geo={c.geo} areas={choices} value="" label={pickPrompt(c.geo)} adds
			placeholder={c.geo === 'intersection' ? 'e.g. Bruckner, Queens Blvd, or pick' : 'Type a name or number, or pick'} onpick={toggle} />
	</div>
{/snippet}

<div class="chart-app" class:phone>
	<div class="grid-left">
		{#if phone}
			<header class="appbar">
				<button class="iconbtn" aria-label="Menu" onclick={onmenu}>☰</button>
				<img class="logo" src={logo} alt="CHEKPEDS logo" />
				<h1 class="apptitle">{views.find(([k]) => k === c.view)?.[1] ?? ''}<span>&nbsp;· NYC Crash Mapper</span></h1>
			</header>
		{:else}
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
		{/if}
		<div class="timeline-row">
			{#if c.view === 'rank'}
				{@render chart?.({ ...ctx, slot: 'controls' })}
			{:else}
				<Timeline {minMonth} {maxMonth} {c} one={c.view === 'trend'} onchange={onstate} />
			{/if}
		</div>
		<div class="detailchart">
			{#if loading}
				<p class="message"><span class="spinner"></span>Loading data...</p>
			{:else if !anyType && !(c.view === 'rank' && (drawn.list.length || (c.geo !== 'intersection' && (c.primary || c.secondary))))}
				<!-- the top 20 of a picked (#123) or drawn (#124) area does not depend on the filters -->
				<p class="message">Select one or more crash filter types</p>
			{:else}
				{@render chart?.({ ...ctx, slot: 'main' })}
			{/if}
		</div>
		<footer class="legend" bind:clientHeight={legendH}>
			<div class="selections">
				{#if c.view !== 'rank'}
					<div class="entity"><i class="key line" style="background:{COLORS.reference}"></i><h6>{c.view === 'trend' ? (REFERENCE_NAMES[c.reference] ?? c.reference) : 'Citywide'}</h6></div>
				{/if}
				{#each c.view === 'rank' ? [] : ctx.drawn as a, i}
					<div class="entity"><i class="key {c.view === 'trend' ? `line drawn${i}` : 'square'}" style="--c:{a.color};background-color:{c.view === 'trend' ? '' : a.color}"></i><h6 title={a.name}>{a.name}</h6></div>
				{/each}
				<!-- an empty slot's prompt shows only while nothing at all is picked; the box in Chart Options says the rest -->
				{#each [['primary', c.primary || (c.secondary || ctx.drawn.length ? null : '')], ['secondary', c.secondary || null]].filter(([, k]) => k !== null) as [which, key]}
					<div class="entity">
						<i class="key {c.view === 'trend' ? 'line' : 'square'}" style="background:{COLORS[which]}"></i>
						<h6 title={label(c.geo, key) || selectPrompt(c.geo)}>{label(c.geo, key) || selectPrompt(c.geo)}</h6>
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

	{#if phone}
		{#if !optionsOpen}
			<button class="fab" style:bottom="{legendH + 12}px" onclick={() => (optionsOpen = true)}>⚲ Chart Options</button>
		{:else}
			<button class="scrim" aria-label="Close" onclick={() => (optionsOpen = false)}></button>
			<Sheet title="Chart Options" onclose={() => (optionsOpen = false)}>
				<div class="opts">{@render options()}</div>
			</Sheet>
		{/if}
	{:else}
		<aside class="sidebar" aria-label="Chart Options">
			<h6 class="opt-title">Chart Options</h6>
			{@render options()}
		</aside>
	{/if}
</div>

<style>
	/* nyc-crash-mapper-chart-view scss/_variables.scss, components/_app.scss */
	.chart-app { position: fixed; inset: 0; z-index: 10; display: grid; grid-template-columns: minmax(0, 1fr) 300px; grid-template-rows: minmax(0, 1fr); gap: 2px;
		background: #989898; color: var(--off-white); font-family: var(--roboto); }
	.grid-left { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: 55px 100px minmax(0, 1fr) minmax(65px, auto); overflow: hidden; background: #3d3d3d; min-width: 0; min-height: 0; }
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
	.ix-note { margin: 0 0 10px; padding: 0 12px; font-size: 12px; line-height: 1.4; opacity: .9; }
	.timeline-row { border-bottom: 2px solid #989898; min-width: 0; }
	.detailchart { position: relative; overflow: auto; min-height: 0; }
	.message { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); font-size: 22px; margin: 0; display: flex; gap: 12px; align-items: center; }
	.spinner { width: 18px; height: 18px; border-radius: 50%; border: 3px solid var(--yellow-orange); border-right-color: transparent; animation: spin 1s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	.legend { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; padding: 10px 20px; border-top: 2px solid #989898; gap: 4px 10px; min-width: 0; }
	/* Names wrap rather than being cut off; when the chart's own legend no longer fits beside
	   them, it moves to the next line (a narrow desktop, about 900 px, cut the second name off). */
	.selections { display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px; min-width: 0; }
	.entity { display: flex; align-items: center; gap: 6px; padding: 5px; min-width: 0; max-width: 100%; }
	.entity h6 { margin: 0; font-size: 13px; text-transform: uppercase; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.key { display: inline-block; width: 15px; flex: 0 0 15px; }
	.key.line { height: 3px; }
	.key.square { height: 15px; }
	/* the drawn areas' dashed and dotted lines on Trend */
	.key.drawn0 { width: 26px; flex-basis: 26px; background: repeating-linear-gradient(90deg, var(--c) 0 9px, transparent 9px 14px); }
	.key.drawn1 { width: 26px; flex-basis: 26px; background: repeating-linear-gradient(90deg, var(--c) 0 3px, transparent 3px 7px); }
	.deselect { border: 0; background: none; color: var(--off-white); font-size: 18px; cursor: pointer; padding: 0 4px; width: auto; flex: 0 0 auto; }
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
	select { height: 25px; background: var(--off-white); color: var(--marine-light); border: 0; font: 500 12px var(--roboto); padding: 0 4px; width: 135px; }
	.areas { display: flex; flex-direction: column; min-height: 220px; flex: 1; }
	.sec { text-transform: uppercase; font-weight: 500; font-size: 14px; margin: 14px 0 10px; }
	.pick-note { font-size: 13px; margin: -4px 0 8px; opacity: 0.85; }
	.chips { display: flex; flex-direction: column; gap: 5px; margin: 0 10px 8px 0; }
	.chips li { display: flex; align-items: center; justify-content: space-between; min-height: 25px; padding-left: 10px; border-radius: 4px;
		background: var(--yellow-orange); color: var(--marine); font: 500 12px/1.3 var(--roboto); }
	.chips button { width: 30px; flex: 0 0 30px; padding: 0; text-align: center; font-size: 18px; background: none; color: var(--marine); }

	/* ===== phone (#30): one column; header as the map page's app bar; Chart Options in a sheet ===== */
	.chart-app.phone { grid-template-columns: minmax(0, 1fr); gap: 0; }
	.phone .grid-left { grid-template-rows: 56px auto minmax(0, 1fr) auto; }
	.phone .timeline-row { padding-bottom: 6px; }
	.appbar { display: flex; align-items: center; gap: 8px; padding: 0 8px; background: rgba(250, 250, 250, .96); border-bottom: 1px solid #d8d8d8; min-width: 0; }
	.appbar .logo { width: 30px; height: 30px; flex: 0 0 30px; }
	.iconbtn { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: transparent;
		border-radius: 6px; color: var(--marine); font-size: 22px; padding: 0; cursor: pointer; line-height: 1; }
	.iconbtn:hover { background: transparent; }
	.apptitle { margin: 0; font-size: 19px; font-weight: 400; color: var(--title); text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
	.apptitle span { font-size: 14px; }
	.phone .legend { flex-wrap: wrap; padding: 6px 12px; row-gap: 4px; }
	.phone .selections { flex-wrap: wrap; gap: 0 10px; }
	.phone .entity { padding: 3px 0; flex: 0 0 auto; max-width: 100%; }
	.phone .entity h6 { white-space: normal; font-size: 12px; }
	.phone .deselect { min-width: 32px; height: 32px; }
	.phone .credits { font-size: 10px; }
	.fab { position: absolute; right: 12px; z-index: 6; width: auto; min-height: 48px; height: auto; padding: 0 16px; border: 0; border-radius: 24px;
		background: var(--off-white); color: var(--marine); font: 700 14px var(--roboto); text-transform: uppercase; letter-spacing: 0;
		box-shadow: 0 2px 8px rgba(0, 0, 0, .35); }
	.scrim { position: absolute; inset: 0; width: auto; height: auto; background: rgba(0, 0, 0, .45); z-index: 7; border: 0; padding: 0; border-radius: 0; }
	.scrim:hover { background: rgba(0, 0, 0, .45); }
	/* bigger touch targets in the sheet */
	.opts button { height: 40px; line-height: 40px; font-size: 12px; }
	.opts select { height: 40px; width: 100%; font-size: 14px; }
	.opts .areas { min-height: 0; }
	.opts .chips { margin-right: 0; }
	.opts .chips li { font-size: 14px; }
	.opts .chips button { width: 44px; height: 44px; flex-basis: 44px; font-size: 20px; }
</style>
