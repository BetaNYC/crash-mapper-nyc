<script>
	// The page: puts the map, its panels and the chart pages together. What they do is in #lib/crashmap.svelte.js.
	import { onMount } from 'svelte';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { asset } from '$app/paths';
	import { createCrashMap } from '#lib/crashmap.svelte.js';
	import { setDataDir } from '#lib/data/store.js';
	import { shown } from '#lib/panels.js';
	import { CHART_VIEWS } from '#lib/state/link.js';
	import Filters from '#lib/Filters.svelte';
	import LoadNotes from '#lib/LoadNotes.svelte';
	import Desktop from '#lib/ui/Desktop.svelte';
	import Legend from '#lib/ui/Legend.svelte';
	import Phone from '#lib/ui/Phone.svelte';

	const LOGO = asset('/img/chekpeds-logo.png');
	const VIEWS = [['map', 'Map'], ['trend', 'Trend'], ['vehicle', 'Vehicle'], ['compare', 'Compare'], ['rank', 'Rank']];

	setDataDir(asset('/data/'));
	const m = createCrashMap(), s = m.s;
	let mapEl;
	onMount(() => m.open(mapEl));

	// The chart pages (with d3) and the pop-up pages load when they are first opened, so the map starts small.
	// Their link already says what to open, so loading the page again is the surest retry.
	const codeFailed = m.fails('code', 'This page did not load.', () => location.reload());
	let ChartPages = $state.raw(/** @type {any} */ (null)), ModalCmp = $state.raw(/** @type {any} */ (null));
	let modal = $state(''); // about, help, disclaimer, copyright, share-url, share-fb, share-tw
	$effect(() => {
		if (CHART_VIEWS.includes(s.view) && !ChartPages) import('#lib/ui/ChartPages.svelte').then((x) => (ChartPages = x.default), codeFailed);
	});
	function openModal(t) {
		modal = t;
		s.menuOpen = false;
		if (!ModalCmp) import('#lib/Modal.svelte').then((x) => (ModalCmp = x.default), (e) => { modal = ''; codeFailed(e); });
	}
	// [About this list] under Intersection (#65): Help, scrolled to the entry on the 500.
	const helpIx = () => { openModal('help'); setTimeout(() => document.getElementById('help-intersections')?.scrollIntoView(), 50); };
	const toRank = () => { if (s.phone) s.sheetOpen = false; m.go('rank'); };
	const note = $derived(`${s.status} · ${s.ms} ms in your browser, no server`);
</script>

<svelte:head><title>NYC Crash Mapper (open source prototype)</title></svelte:head>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && s.panels.full && !modal) m.setPanel('full', false); }} />

{#snippet filters(folded)}
	<Filters f={s.f} identifiers={s.identifiers} minMonth={s.minMonth} maxMonth={s.maxMonth} maxDate={s.maxDate} picked={s.picked} {folded}
		drawing={s.drawing} oncancel={m.cancelDrawing} ondraw={m.startDrawing} ondrawn={m.drawnChanged} onrename={m.renamed}
		onchange={m.refresh} onarea={m.pickArea} onpick={m.pickAddress} ondownload={m.download}
		pk={m.pk} onparking={m.toggleParking} onparkingtype={m.parkingTypes} sm={m.sm} onsummons={m.toggleSummons} onsummonstype={m.summonsTypes}
		ij={m.ij} oninjuries={m.toggleDisks} sh={s.houses} top={s.top} ontop={m.toggleTop} onhelp={helpIx} onrank={toRank} onfly={m.flyToIx} />
{/snippet}

<div class="app" class:phone={s.phone} class:full={s.panels.full} class:nostats={!shown(s.panels, 'stats')}>
	<div class="map" bind:this={mapEl}></div>
	<Legend {m} onmore={() => openModal('help')} />
	{#if s.phone}<Phone {m} logo={LOGO} views={VIEWS} {openModal} {filters} {note} />
	{:else}<Desktop {m} logo={LOGO} views={VIEWS} {openModal} {filters} {note} />{/if}
	{#if CHART_VIEWS.includes(s.view) && ChartPages}<ChartPages {m} logo={LOGO} views={VIEWS} {openModal} onhelp={helpIx} />{/if}
	{#if s.view === 'map' || s.failed.code}<LoadNotes notes={m.notes} />{/if}
	{#if modal && ModalCmp}<ModalCmp type={modal} minDate={s.minMonth} onclose={() => (modal = '')} />{/if}
</div>

<style>
	/* Colors, fonts and focus: src/app.css (CHEKPEDS's colors as NYSDS tokens, #100). */
	.app { position: fixed; inset: 0; overflow: hidden; color: var(--off-white); }
	.map { position: absolute; inset: 0; }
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
	.phone :global(.maplibregl-ctrl-top-right) { top: 60px; }
	.phone :global(.maplibregl-ctrl-group button) { width: 44px; height: 44px; }
	.phone :global(.maplibregl-ctrl-bottom-right) { bottom: 80px; }
	:global(.pop.pk ul) { margin: 0 0 4px; padding-left: 16px; font-size: 11px; }
	:global(.pop .pk-note) { margin-top: 6px; font-style: italic; }
	.nostats :global(.maplibregl-ctrl-bottom-right) { bottom: 0; }
	.app:not(.phone):not(.full).nostats :global(.maplibregl-ctrl-bottom-right) { left: 140px; }
	.app.phone.nostats :global(.maplibregl-ctrl-bottom-right) { bottom: 64px; }
	.app.phone.full :global(.maplibregl-ctrl-bottom-right) { bottom: 0; }
</style>
