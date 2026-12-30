<script>
	// The page: puts the map, its panels and the chart pages together. What they do is in #lib/crashmap.svelte.js.
	import { onMount, tick } from 'svelte';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { asset } from '$app/paths';
	import { loadCode } from '#lib/code.js';
	import { createCrashMap } from '#lib/crashmap.svelte.js';
	import { setDataDir } from '#lib/data/store.js';
	import { shown } from '#lib/panels.js';
	import { CHART_VIEWS } from '#lib/state/link.js';
	import Filters from '#lib/Filters.svelte';
	import LoadNotes from '#lib/LoadNotes.svelte';
	import Desktop from '#lib/ui/Desktop.svelte';
	import Legend from '#lib/ui/Legend.svelte';
	import Phone from '#lib/ui/Phone.svelte';

	const VIEWS = [['map', 'Map'], ['trend', 'Trend'], ['vehicle', 'Vehicle'], ['compare', 'Compare'], ['rank', 'Rank']];

	setDataDir(asset('/data/'));
	const m = createCrashMap(), s = m.s;
	let mapEl;
	onMount(() => m.open(mapEl));

	// The chart pages (with d3) and the pop-up pages load when they are first opened, so the map starts small.
	// Their link already says what to open, so loading the page again is the surest retry.
	const codeFailed = m.failsUntil('code', 'This page did not load.', location.pathname);
	const code = (load, use) => loadCode(load).then((x) => { delete s.failed.code; use(x.default); }).catch((e) => { modal = ''; codeFailed(e); });
	let ChartPages = $state.raw(/** @type {any} */ (null)), ModalCmp = $state.raw(/** @type {any} */ (null));
	let modal = $state(''); // help, share-url, share-fb, share-tw
	$effect(() => {
		if (CHART_VIEWS.includes(s.view) && !ChartPages) code(() => import('#lib/ui/ChartPages.svelte'), (x) => (ChartPages = x));
	});
	const onChart = $derived(CHART_VIEWS.includes(s.view) && !!ChartPages);
	// The button that opened another page is hidden there: put the focus on that page's own menu, never nowhere.
	// Not when the site opens: only after somebody goes from one page to another.
	$effect(() => {
		onChart;
		if (!s.turns) return;
		tick().then(() => { if (document.activeElement === document.body || document.activeElement?.closest('[inert]')) /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.menu [aria-current], .appbar button')]).find((e) => e.offsetParent && !e.closest('[inert]'))?.focus({ preventScroll: true }); });
	});
	function openModal(t) {
		modal = t;
		s.menuOpen = false;
		if (!ModalCmp) code(() => import('#lib/Modal.svelte'), (x) => (ModalCmp = x));
	}
	$effect(() => { s.view; modal = ''; }); // Back with a pop-up page open closes it too (#148)
	const toRank = () => { if (s.phone) s.sheetOpen = false; m.go('rank'); };
	const note = $derived(`${s.status} · ${s.ms} ms in your browser, no server`);
</script>

<svelte:head><title>NYC Crash Mapper</title></svelte:head>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && s.panels.full && !modal) m.setPanel('full', false); }}
	onclick={(e) => { if (/** @type {Element} */ (e.target).closest?.('a[href*="/about/"]')) m.leave(); }} />

{#snippet filters(folded)}
	<Filters f={s.f} identifiers={s.identifiers} minMonth={s.minMonth} maxMonth={s.maxMonth} maxDate={s.maxDate} picked={s.picked} {folded}
		drawing={s.drawing} oncancel={m.cancelDrawing} ondraw={m.startDrawing} ondrawn={m.drawnChanged} onrename={m.renamed}
		onchange={m.refresh} onarea={m.pickArea} onpick={m.pickAddress} ondownload={m.download}
		pk={m.pk} onparking={m.toggleParking} onparkingtype={m.parkingTypes} sm={m.sm} onsummons={m.toggleSummons} onsummonstype={m.summonsTypes}
		ij={m.ij} oninjuries={m.toggleDisks} sh={s.houses} top={s.top} ontop={m.toggleTop} onrank={toRank} onfly={m.flyToIx} />
{/snippet}

<div class="app" class:phone={s.phone} class:full={s.panels.full} class:nostats={!shown(s.panels, 'stats')}>
	<!-- behind a chart page the map cannot be reached: not with Tab, not by a screen reader -->
	<div class="map" bind:this={mapEl} inert={onChart}></div>
	<Legend {m} onmore={() => openModal('help')} />
	{#if s.phone}<Phone {m} views={VIEWS} {openModal} {filters} {note} />
	{:else}<div class="behind" inert={onChart}><Desktop {m} views={VIEWS} {openModal} {filters} {note} /></div>{/if}
	{#if onChart}<ChartPages {m} views={VIEWS} {openModal} />{/if}
	{#if s.view === 'map' || s.failed.code || s.failed.fresh}<LoadNotes notes={m.notes} />{/if}
	{#if modal && ModalCmp}<ModalCmp type={modal} onclose={() => (modal = '')} />{/if}
</div>

<style>
	/* Colors, fonts and focus: src/app.css (CHEKPEDS's colors as NYSDS tokens, #100). */
	.app { position: fixed; inset: 0; overflow: hidden; color: var(--off-white); }
	.map { position: absolute; inset: 0; }
	.behind { display: contents; }
	/* a phone's zoom buttons; the desktop has the original's own */
	.app:not(.phone) :global(.maplibregl-ctrl-top-right) { display: none; }
	:global(.maplibregl-ctrl-bottom-right) { right: auto; left: 0; bottom: 116px; }
	.app:not(.phone) :global(.maplibregl-ctrl-attrib) { background: transparent; }
	/* popup: the original's dark infowindow */
	:global(.crash-pop) { z-index: 3; } /* over the layer legend and the zoom buttons, so its X is never under them (#156) */
	:global(.crash-pop .maplibregl-popup-content) { background: var(--ui-grey); color: var(--off-white); border-radius: 4px; padding: 10px 44px 6px 10px; min-height: 44px; font-family: var(--roboto); }
	:global(.crash-pop .pop-text) { overflow-y: auto; overflow-wrap: anywhere; }
	:global(.crash-pop[class*='anchor-top'] .maplibregl-popup-tip) { border-bottom-color: var(--ui-grey); }
	:global(.crash-pop[class*='anchor-bottom'] .maplibregl-popup-tip) { border-top-color: var(--ui-grey); }
	:global(.crash-pop.maplibregl-popup-anchor-left .maplibregl-popup-tip) { border-right-color: var(--ui-grey); }
	:global(.crash-pop.maplibregl-popup-anchor-right .maplibregl-popup-tip) { border-left-color: var(--ui-grey); }
	:global(.crash-pop .maplibregl-popup-close-button) { width: 44px; height: 44px; padding: 0; color: var(--off-white); font-size: 26px; }
	:global(.pop h4) { margin: 0; font-size: 12px; font-weight: 700; }
	:global(.pop p) { margin: 0 0 4px; font-size: 11px; }
	:global(.pop .grp + .grp) { border-top: 1px solid var(--off-white); margin-top: 6px; padding-top: 6px; }
	.phone :global(.maplibregl-ctrl-top-right) { top: 60px; }
	/* the street map's own buttons and credits, in the site's look */
	:global(.maplibregl-map) { font-family: var(--roboto); }
	.phone :global(.maplibregl-ctrl-group) { background: var(--off-white); box-shadow: var(--shadow); }
	.phone :global(.maplibregl-ctrl-group button) { width: 44px; height: 44px; color: var(--marine-light); font: 24px var(--roboto); }
	.phone :global(.maplibregl-ctrl-icon) { display: none !important; }
	.phone :global(.maplibregl-ctrl-zoom-in::after) { content: '+'; }
	.phone :global(.maplibregl-ctrl-zoom-out::after) { content: '−'; }
	.phone :global(.maplibregl-ctrl-bottom-right) { bottom: 80px; }
	:global(.pop.pk ul) { margin: 0 0 4px; padding-left: 16px; font-size: 11px; }
	:global(.pop .pk-note) { margin-top: 6px; font-style: italic; }
	.nostats :global(.maplibregl-ctrl-bottom-right) { bottom: 0; }
	.app:not(.phone):not(.full).nostats :global(.maplibregl-ctrl-bottom-right) { left: 140px; }
	.app.phone.nostats :global(.maplibregl-ctrl-bottom-right) { bottom: 64px; }
	.app.phone.full :global(.maplibregl-ctrl-bottom-right) { bottom: 0; }
</style>
