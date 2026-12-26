<script>
	// The page: the map, its panels and the chart pages. What they do is in #lib/crashmap.svelte.js.
	import { onMount } from 'svelte';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { asset } from '$app/paths';
	import { createCrashMap } from '#lib/crashmap.svelte.js';
	import { setDataDir } from '#lib/data/store.js';
	import LoadNotes from '#lib/LoadNotes.svelte';
	import * as P from '#lib/parking.js';
	import * as SM from '#lib/summons.js';
	import * as IJ from '#lib/injuries.js';
	import * as ST from '#lib/stations.js';
	import * as PN from '#lib/panels.js';
	import * as R from '#lib/range.js';
	import Filters from '#lib/Filters.svelte';
	import Stats from '#lib/Stats.svelte';
	import StatsBar from '#lib/StatsBar.svelte';
	import NavExtras from '#lib/NavExtras.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import { ix } from '#lib/ixstate.svelte.js';
	import { ringCard } from '#lib/boardix.js';
	import { CHART_VIEWS } from '#lib/state/link.js';

	const LOGO = asset('/img/chekpeds-logo.png');
	const VIEWS = [['map', 'Map'], ['trend', 'Trend'], ['vehicle', 'Vehicle'], ['compare', 'Compare'], ['rank', 'Rank']];
	const n = (v) => (v ?? 0).toLocaleString();

	setDataDir(asset('/data/'));
	const m = createCrashMap(), s = m.s;
	const c = $derived(s.c); // the chart pages' settings
	let mapEl;
	onMount(() => m.open(mapEl));

	// The chart pages (with d3) and the pop-up pages load when they are first opened, so the map starts small.
	// Their link already says what to open, so loading the page again is the surest retry.
	const codeFailed = m.fails('code', 'This page did not load.', () => location.reload());
	let ChartUI = $state.raw(/** @type {any} */ (null)), ModalCmp = $state.raw(/** @type {any} */ (null));
	let modal = $state(''); // about, help, disclaimer, copyright, share-url, share-fb, share-tw
	$effect(() => {
		if (!CHART_VIEWS.includes(s.view) || ChartUI) return;
		Promise.all([import('#lib/chart/ChartView.svelte'), import('#lib/chart/Trend.svelte'), import('#lib/chart/Rank.svelte'), import('#lib/chart/Compare.svelte'), import('#lib/chart/Vehicle.svelte')])
			.then(([ChartView, Trend, Rank, Compare, Vehicle]) => (ChartUI = { ChartView: ChartView.default, Trend: Trend.default, Rank: Rank.default, Compare: Compare.default, Vehicle: Vehicle.default }), codeFailed);
	});
	function openModal(t) {
		modal = t;
		s.menuOpen = false;
		if (!ModalCmp) import('#lib/Modal.svelte').then((x) => (ModalCmp = x.default), (e) => { modal = ''; codeFailed(e); });
	}
	// [About this list] under Intersection (#65): Help, scrolled to the entry on the 500.
	const helpIx = () => { openModal('help'); setTimeout(() => document.getElementById('help-intersections')?.scrollIntoView(), 50); };
	const toRank = () => { if (s.phone) s.sheetOpen = false; m.go('rank'); };

	const showStats = $derived(PN.shown(s.panels, 'stats'));
	const note = $derived(`${s.status} · ${s.ms} ms in your browser, no server`);
</script>

<svelte:head><title>NYC Crash Mapper (open source prototype)</title></svelte:head>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && s.panels.full && !modal) m.setPanel('full', false); }} />

<div class="app" class:phone={s.phone} class:full={s.panels.full} class:nostats={!showStats}>
	<div class="map" bind:this={mapEl}></div>
	{#if (m.pk.on || m.sm.on || m.ij.on || s.houses.on || s.ringsOn) && s.view === 'map' && !s.panels.full && !s.panels.legend}
		<!-- #102: the legend folded (a phone starts this way): one small button brings it back -->
		<button class="pk-key-btn" aria-expanded="false" aria-controls="pk-key" onclick={() => m.setPanel('legend', true)}>
			{#if m.sm.on}<i class="sq" style:background={SM.GROUPS[0].color} aria-hidden="true"></i>{:else if m.ij.on}<i class="ijd" aria-hidden="true"></i>{:else if m.pk.on}<i aria-hidden="true"></i>{:else if s.ringsOn}<i class="ring" aria-hidden="true"></i>{/if}Legend
		</button>
	{:else if (m.pk.on || m.sm.on || m.ij.on || s.houses.on || s.ringsOn) && s.view === 'map' && !s.panels.full}
		<!-- #36, #84, #99: what the marks are, in sight while a layer is on; folds away (#102) -->
		<div class="pk-key" id="pk-key" role="note" aria-label="Map layers legend">
			<button class="fold" aria-expanded="true" aria-controls="pk-key" aria-label="Fold the legend" title="Fold the legend" onclick={() => m.setPanel('legend', false)}>–</button>
			{#if m.pk.on}<strong><i aria-hidden="true"></i>Illegal parking reports (311)</strong>
				<span>Reports, not proven violations.</span>{/if}
			{#if m.sm.on}<strong><i class="sq" aria-hidden="true"></i>Traffic summonses (NYPD)</strong>
				<ul class="key-groups" aria-label="Summons colors by vehicle type">
					{#each SM.GROUPS as g}<li><i class="sq" style:background={g.color} aria-hidden="true"></i>{g.label}</li>{/each}
				</ul>
				<span>{SM.POINT_NOTE}</span>{/if}
			{#if s.ringsOn}<strong><i class="ring" aria-hidden="true"></i>Numbered rings</strong>
				<span>The top intersections here (up to 50) with the most crashes that injured or killed someone, numbered by rank. Click or tap one for its counts.</span>{/if}
			{#if s.houses.on}<strong><span class="shield" aria-hidden="true">{@html ST.shieldSVG(0.7)}</span>NYPD station houses</strong>{/if}
			{#if m.ij.on}<strong><i class="ijd" aria-hidden="true"></i>Injuries &amp; deaths (disks)</strong>
				<ul class="key-groups" aria-label="Injury and death disks by person type">
					{#each IJ.TYPES as t}
						<li><i class="ijd {t.mark}" style:background-color={IJ.INJ_COLOR} style:color={IJ.EDGE} aria-hidden="true"></i>{t.label} injured</li>
						<li><i class="ijd {t.mark}" style:background-color={IJ.KILLED_COLOR} style:color="#fff" aria-hidden="true"></i>{t.label} killed</li>
					{/each}
				</ul>
				<span>One disk per person. {#if s.tilted}In 3D the marks are hidden: click or tap a column to see who.{' '}{/if}{IJ.POINT_NOTE}</span>{/if}
			{#if [m.pk.on, m.ij.on, m.sm.on].filter(Boolean).length > 1}<span>Side by side, left to right: {[m.pk.on && 'parking', m.ij.on && 'injuries', m.sm.on && 'summonses'].filter(Boolean).join(', ')}. Tilted, all piles share one height scale, so taller means more.</span>{/if}
			<span><button onclick={() => openModal('help')}>More</button></span>
		</div>
	{/if}

	{#if s.phone}
		<!-- on the chart pages the chart's own app bar takes over (#30) -->
		{#if s.view === 'map'}<header class="appbar">
			<button class="iconbtn menu-btn" aria-label="Menu" aria-expanded={s.menuOpen} onclick={() => (s.menuOpen = true)}>☰</button>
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
				{#each VIEWS as [k, label]}
					<li><button class:active={s.view === k} aria-current={s.view === k ? 'page' : undefined} onclick={() => m.go(k)}>{label}</button></li>
				{/each}
				<NavExtras {openModal} />
			</ul>
		</header>
		<div class="zoom-controls">
			<button aria-label="Zoom in" onclick={m.zoomIn}>+</button>
			<button aria-label="Zoom out" onclick={m.zoomOut}>−</button>
			<button class="full-btn" aria-pressed={s.panels.full} title={s.panels.full ? 'Show the panels again' : 'Full-screen map: hide the panels'}
				aria-label="Full-screen map" onclick={() => m.setPanel('full', !s.panels.full)}>{s.panels.full ? '⤡' : '⤢'}</button>
			<button class="tilt-btn" aria-pressed={s.tilted} aria-label="3D map" title={s.tilted ? 'Back to a flat map' : 'Tilt the map to see the piles in 3D'} onclick={m.toggle3d}>3D</button>
		</div>
		{#if showStats}<p class="map-stats-disclaimer"><strong>Note:</strong> Map data may differ from stats below due to lack of location information provided by the NYPD.</p>{/if}

		{#if !s.panels.full}<aside class="ui app-options-filters" class:folded={!s.panels.options} aria-label="Map Options">
			<details class="map-options" open={s.panels.options} ontoggle={(e) => m.setPanel('options', e.currentTarget.open)}>
				<summary>Map Options</summary>
				<div class="scroll">
					<Filters f={s.f} identifiers={s.identifiers} minMonth={s.minMonth} maxMonth={s.maxMonth} maxDate={s.maxDate} picked={s.picked} drawing={s.drawing} oncancel={m.cancelDrawing} ondraw={m.startDrawing} ondrawn={m.drawnChanged} onrename={m.renamed}
						onchange={m.refresh} onarea={m.pickArea} onpick={m.pickAddress} ondownload={m.download} pk={m.pk} onparking={m.toggleParking} onparkingtype={m.parkingTypes} sm={m.sm} onsummons={m.toggleSummons} onsummonstype={m.summonsTypes}
						ij={m.ij} oninjuries={m.toggleDisks} sh={s.houses} top={s.top} ontop={m.toggleTop} onhelp={helpIx} onrank={toRank} onfly={m.flyToIx} />
				</div>
			</details>
		</aside>{/if}
		{#if showStats}
			<section class="ui app-stats-legend" aria-label="Stats">
				{#if s.stats || s.loading.crashes !== null}<StatsBar stats={s.stats} factors={s.factors} loading={m.loading} startDate={s.f.startDate} endDate={s.f.endDate} maxDate={s.maxDate} />{:else if s.view === 'map'}<p class="loading">{s.status}</p>{/if}
				<button class="fold-stats" aria-expanded="true" title="Fold the stats bar" onclick={() => m.setPanel('stats', false)}>Hide stats ▾</button>
			</section>
		{:else if !s.panels.full}
			<button class="show-stats" aria-expanded="false" onclick={() => m.setPanel('stats', true)}>Show stats ▴</button>
		{/if}
		<p class="speed">{note}</p>
	{/if}

	<!-- Phone: stats bar, Map Options button, sheets -->
	{#if s.phone && s.view === 'map'}
		{#if s.card?.kind === 'pk'}
			{@const r = s.card.r}
			<section class="crash-card" aria-label="Illegal parking reports">
				<div class="ph"><h6>Illegal parking reports to 311</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
				<p class="sub">{n(r.n)} report{r.n === 1 ? '' : 's'} at this spot, {P.monthSpan(r.first, r.last)}</p>
				<dl>
					{#if r.addr}<dt>Address given</dt><dd>{r.addr}</dd>{/if}
					{#each String(r.types ?? '').split('; ') as t}
						{@const i = t.lastIndexOf(': ')}<dt>{t.slice(0, i)}</dt><dd>{t.slice(i + 2)}</dd>
					{/each}
				</dl>
				<p class="sub">A report to 311 is not a proven violation. Source: NYC 311 via NYC Open Data, modified by BetaNYC.</p>
			</section>
		{:else if s.card?.kind === 'sm'}
			{@const c = SM.card(s.card.r)}
			<section class="crash-card" aria-label="Traffic summonses">
				<div class="ph"><h6>{c.title}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
				<p class="sub">{c.line}</p>
				<h6 class="card-h">By vehicle type</h6>
				<ul class="card-list">{#each c.cats as x}<li>{x}</li>{/each}</ul>
				<h6 class="card-h">Top violation codes</h6>
				<ul class="card-list">{#each c.codes as x}<li>{x}</li>{/each}</ul>
				{#if c.more}<p class="sub">and {c.more} more code{c.more === 1 ? '' : 's'}</p>{/if}
				<p class="sub">{c.notes.join(' ')} Source: NYPD via NYC Open Data, modified by BetaNYC. {SM.WORDS_NOTE}</p>
			</section>
		{:else if s.card?.kind === 'ij'}
			{@const c = IJ.card(s.card.r)}
			<section class="crash-card" aria-label={c.title}>
				<div class="ph"><h6>{c.title}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
				<p class="sub">{c.line}</p>
				<h6 class="card-h">By person type</h6>
				<ul class="card-list">{#each c.rows as x}<li>{x}</li>{/each}</ul>
				<p class="sub">{c.notes.join(' ')} {c.source}</p>
			</section>
		{:else if s.card?.kind === 'sh'}
			<section class="crash-card" aria-label="NYPD station house">
				<div class="ph"><h6>{ST.title(s.card.r)}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
				<p class="sub">{s.card.r.address}{s.card.r.borough ? `, ${s.card.r.borough}` : ''}</p>
				<p class="sub">Source: <a href={ST.safeUrl(s.card.r.source_url)} target="_blank" rel="noopener">NYPD's precincts page</a>, read {s.card.r.checked}; placed on the map by BetaNYC.</p>
			</section>
		{:else if s.card?.kind === 'bix'}
			{@const c = ringCard(s.card.r, ix.m)}
			{@const g = s.card.groups}
			<section class="crash-card" aria-label="Top intersection in this board">
				<div class="ph"><h6>{c.title}</h6>
					<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
				<ul class="card-list">{#each c.lines as x}<li>{x}</li>{/each}</ul>
				<p class="sub">{c.note}</p>
				{#if g}<p class="sub"><button class="link" onclick={() => { s.crash = g; s.card = null; }}>Show the crashes for the dates picked</button></p>{/if}
			</section>
		{:else if s.crash}
			<section class="crash-card" aria-label="Crash details">
				{#each s.crash as c, i}
					<div class="ph">
						<h6>{[c.on_street_name, c.cross_street_name].filter(Boolean).join(' & ') || 'Unknown street'}</h6>
						{#if i === 0}<button class="iconbtn light" aria-label="Close" onclick={() => (s.crash = null)}>✕</button>{/if}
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
		{:else if s.drawing}
			<section class="crash-card draw-help" aria-label="Drawing an area">
				<p>Tap the map to add points. Tap the first point again to finish. Drag to move the map.</p>
				<button onclick={m.cancelDrawing}>Cancel drawing</button>
			</section>
		{:else if !s.panels.full}
			<button class="fab" onclick={() => (s.sheetOpen = true)}>⚲ Map Options</button>
			{#if !s.panels.stats}
				<button class="show-stats" aria-expanded="false" onclick={() => m.setPanel('stats', true)}>Show stats ▴</button>
			{:else}
			<button class="statsbar" aria-expanded={s.statsOpen} onclick={() => (s.statsOpen = true)}>
				{#if s.stats || s.loading.crashes !== null}
					<span class="txt">
						<span class="t1">From {R.dayRange(s.f.startDate, s.f.endDate, s.maxDate).join(' – ')}</span>
						<span class="t2">{s.stats ? `${n(s.stats.total_crashes)} Total Crashes` : `Loading…${m.loading}`}</span>
						<span class="t3">Fatalities {s.stats ? n(s.stats.persons_killed) : '–'} · Injuries {s.stats ? n(s.stats.persons_injured) : '–'}</span>
					</span>
					<span class="chev" aria-hidden="true">▲</span>
				{:else}<span class="txt">{s.status}</span>{/if}
			</button>
			<button class="iconbtn light fold-bar" aria-label="Hide the stats bar" title="Hide the stats bar" onclick={() => m.setPanel('stats', false)}>▾</button>
			{/if}
		{/if}
		<button class="full-btn phone-full" aria-pressed={s.panels.full} aria-label="Full-screen map"
			title={s.panels.full ? 'Show the panels again' : 'Full-screen map: hide the panels'} onclick={() => m.setPanel('full', !s.panels.full)}>{s.panels.full ? '⤡' : '⤢'}</button>
		<button class="tilt-btn phone-tilt" aria-pressed={s.tilted} aria-label="3D map" title={s.tilted ? 'Back to a flat map' : 'Tilt the map to see the piles in 3D'} onclick={m.toggle3d}>3D</button>
	{/if}

	{#if s.phone && (s.sheetOpen || s.statsOpen || s.menuOpen)}
		<button class="scrim" class:over={s.menuOpen} aria-label="Close" onclick={() => { s.sheetOpen = s.statsOpen = s.menuOpen = false; }}></button>
	{/if}

	{#if s.phone && s.sheetOpen}
		<Sheet title="Map Options" onclose={() => (s.sheetOpen = false)}>
			<Filters f={s.f} identifiers={s.identifiers} minMonth={s.minMonth} maxMonth={s.maxMonth} maxDate={s.maxDate} picked={s.picked} folded drawing={s.drawing} oncancel={m.cancelDrawing} ondraw={m.startDrawing} ondrawn={m.drawnChanged} onrename={m.renamed}
						onchange={m.refresh} onarea={m.pickArea} onpick={m.pickAddress} ondownload={m.download} pk={m.pk} onparking={m.toggleParking} onparkingtype={m.parkingTypes} sm={m.sm} onsummons={m.toggleSummons} onsummonstype={m.summonsTypes}
						ij={m.ij} oninjuries={m.toggleDisks} sh={s.houses} top={s.top} ontop={m.toggleTop} onhelp={helpIx} onrank={toRank} onfly={m.flyToIx} />
		</Sheet>
	{/if}

	{#if s.phone && s.statsOpen && (s.stats || s.loading.crashes !== null)}
		<Sheet title="Stats" onclose={() => (s.statsOpen = false)}>
			<Stats stats={s.stats} factors={s.factors} loading={m.loading} startDate={s.f.startDate} endDate={s.f.endDate} maxDate={s.maxDate} {note} />
		</Sheet>
	{/if}

	{#if s.phone && s.menuOpen}
		<nav class="drawer" aria-label="Menu">
			<div class="dhead">
				<button class="iconbtn" aria-label="Close menu" onclick={() => (s.menuOpen = false)}>✕</button>
				<img class="logo" src={LOGO} alt="" /><span class="apptitle small">NYC Crash Mapper</span>
			</div>
			<ul>
				{#each VIEWS as [k, label]}
					<li><button class:active={s.view === k} aria-current={s.view === k ? 'page' : undefined} onclick={() => m.go(k)}>{label}</button></li>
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
	{#if CHART_VIEWS.includes(s.view) && ChartUI}
		{@const ChartView = ChartUI.ChartView}
		{@const Trend = ChartUI.Trend}
		{@const Rank = ChartUI.Rank}
		{@const Compare = ChartUI.Compare}
		{@const Vehicle = ChartUI.Vehicle}
		<ChartView {c} minMonth={s.minMonth} maxMonth={s.maxMonth} phone={s.phone} logo={LOGO} views={VIEWS} go={m.go} {openModal} onstate={m.writeLink}
			onmenu={() => (s.menuOpen = true)} ondraw={m.drawForChart}>
			{#snippet chart(ctx)}
				{#if c.view === 'rank'}
					<Rank {ctx} {c} slot={ctx.slot} onhelp={helpIx} />
				{:else if ctx.slot === 'main' && c.view === 'trend'}
					<Trend {ctx} {c} onstate={m.writeLink} />
				{:else if c.view === 'compare' && ctx.slot !== 'controls'}
					<Compare {ctx} {c} slot={ctx.slot} />
				{:else if c.view === 'vehicle' && ctx.slot !== 'controls'}
					<Vehicle {ctx} {c} slot={ctx.slot} />
				{/if}
			{/snippet}
		</ChartView>
	{/if}
	{#if s.view === 'map' || s.failed.code || s.failed.fresh}<LoadNotes notes={m.notes} />{/if}
	{#if modal && ModalCmp}<ModalCmp type={modal} minDate={s.minMonth} onclose={() => (modal = '')} />{/if}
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
