<script module>
	export { up };
</script>

<script>
	// What About and the page under it share (#154): the site's top bar and menu, "On this page", the way back, and the
	// look of the text, which is the panels' (#155: colors and font in src/app.css).
	// Every link to the map is a full page load: the map page starts from its link, and the visit counter counts pages as it loads.
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import { loadCode } from '../code.js';
	import LoadNotes from '../LoadNotes.svelte';
	import { longDate } from '../ixlist.js';
	import { ABOUT, keptPlace } from '../state/place.js';
	import Drawer from './Drawer.svelte';
	import PhoneBar from './PhoneBar.svelte';
	import TopBar from './TopBar.svelte';

	/** @type {{ title: string, meta: any, under?: boolean, toc: any[][], children: import('svelte').Snippet }} toc: [id, words, the ones inside it] */
	let { title, meta, under = false, toc, children } = $props();
	const NAMES = { map: 'Map', trend: 'Trend', vehicle: 'Vehicle', compare: 'Compare', rank: 'Rank' };
	const here = $derived(under ? 'about/changes' : 'about');
	let kept = $state(''), links = $state(/** @type {Record<string, string>} */ ({})); // where they were on the page the person came from
	const from = $derived(NAMES[new URLSearchParams(kept.replace(/^[^?]*\?/, '')).get('view') ?? ''] ?? 'the map');
	const views = $derived(Object.entries(NAMES).map(([k, label]) => [k, label, asset('/') + (links[k] ?? (k === 'map' ? '' : `?view=${k}${k === 'compare' ? '&compare=areas' : ''}`))]));
	onMount(() => { const place = keptPlace(); kept = place?.here ?? ''; links = place?.links ?? {}; });

	// Parts that fold (details.fold): folded on a phone, open where there is room. A link to a word inside opens it first.
	const PHONE = '(max-width: 767px), (max-height: 499px)'; // as the bars, below
	function reveal(/** @type {string} */ hash) {
		const to = hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
		let opened = false;
		for (let d = to?.closest('details'); d; d = d.parentElement?.closest('details')) if (!d.open) opened = d.open = true;
		return opened ? to : null;
	}
	const openAll = () => document.querySelectorAll('details.fold').forEach((d) => (/** @type {HTMLDetailsElement} */ (d).open = true));
	onMount(() => {
		const phone = matchMedia(PHONE).matches, to = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
		if (phone) reveal(location.hash); else openAll();
		if (!to) return;
		to.scrollIntoView();
		// The font can come after this and move the text (Safari does not hold its place): go there again, unless the person has scrolled.
		const at = scrollY;
		document.fonts?.ready.then(() => { if (scrollY === at) to.scrollIntoView(); });
	});
	const onclick = (/** @type {MouseEvent} */ e) => { const a = /** @type {HTMLAnchorElement | null} */ (/** @type {Element} */ (e.target).closest?.('a[href^="#"]')); if (a) reveal(a.hash); };

	let menuOpen = $state(false), modal = $state(''), failed = $state(false), ModalCmp = $state.raw(/** @type {any} */ (null));
	function openModal(t) {
		menuOpen = failed = false;
		modal = t;
		if (!ModalCmp) loadCode(() => import('../Modal.svelte')).then((x) => (ModalCmp = x.default)).catch(() => (failed = true));
	}
</script>

<svelte:window {onclick} onhashchange={() => reveal(location.hash)?.scrollIntoView()} onbeforeprint={openAll} />
<svelte:head><title>{under ? `${title} | NYC Crash Mapper` : title}</title></svelte:head>

<!-- the end of a section, on both pages -->
{#snippet up()}<p class="to-top"><a href="#contents"><span class="sign" aria-hidden="true">↑</span> Back to “On this page”</a></p>{/snippet}

{#snippet list(items)}<ul>{#each items as [id, words, inside] (id)}<li class:has={inside}><a href="#{id}">{words}</a>{#if inside}{@render list(inside)}{/if}</li>{/each}</ul>{/snippet}

{#snippet back()}<a class="back" href="{asset('/')}{kept}" data-sveltekit-reload><span class="sign" aria-hidden="true">←</span> Back to {from}</a>{/snippet}

<div class="page">
	<!-- which bar shows is the window's size alone, so the page reads right before any script runs -->
	<div class="bars">
		<div class="wide"><TopBar {views} {here} {openModal} /></div>
		<div class="narrow"><PhoneBar page="About" open={menuOpen} onmenu={() => (menuOpen = true)} /></div>
	</div>
	{#if menuOpen}<Drawer {views} {here} {openModal} onclose={() => (menuOpen = false)} />{/if}
	<main>
		<div class="top">
			<p class="up">{#if under}<a href={ABOUT} data-sveltekit-reload><span class="sign" aria-hidden="true">←</span> About NYC Crash Mapper</a>{:else}{@render back()}{/if}</p>
			<h1>{title}</h1>
			<!-- the dates of the data, once, from the data itself -->
			{#if meta?.min_date && meta.max_date}<p class="dates">Crashes from {longDate(meta.min_date)} to {longDate(meta.max_date)}.</p>{/if}
		</div>
		<!-- "Back to On this page" lands here with the focus, so the next Tab is the first link. On a computer the list stays in
		     sight, and this box starts at the top of the page. -->
		<nav class="contents" id="contents" tabindex="-1" aria-labelledby="on-this-page"><div class="toc">
			<h2 id="on-this-page">On this page</h2>
			{@render list(toc)}
		</div></nav>
		<div class="text">
			{@render children()}
			<p class="end">{@render back()}</p>
		</div>
	</main>
	{#if failed}<div class="note"><LoadNotes notes={[{ text: 'This page did not load.', retry: () => openModal(modal) }]} /></div>{/if}
	{#if modal && ModalCmp}<ModalCmp type={modal} onclose={() => (modal = '')} />{/if}
</div>

<style>
	:global(html) { scroll-padding-top: 72px; } /* a #link, or what gets the focus, stops below the bar */
	.page { min-height: 100%; background: var(--grey); color: var(--off-white); }
	.bars { position: sticky; top: 0; z-index: 2; }
	.narrow { display: none; }
	@media (max-width: 767px), (max-height: 499px) { .wide { display: none; } .narrow { display: block; } } /* as crashmap.svelte.js (SHORT_PX) */
	.note { position: fixed; z-index: 3; top: 0; left: 0; right: 0; }
	main { max-width: 760px; margin: 0 auto; padding: 0 16px 40px; }
	.contents:focus { outline: none; }
	.contents:focus .toc { outline: 3px solid var(--yellow-orange); outline-offset: 2px; }
	.toc { margin: 16px 0; padding: 12px 16px; border-top: 3px solid var(--orange-red); border-radius: 0 0 4px 4px; background: var(--grey-2); }
	h2 { margin: 0; font-size: 14px; font-weight: 500; text-transform: uppercase; }
	.toc ul { list-style: none; margin: 0; padding: 0; }
	.toc a { display: flex; align-items: center; min-height: 44px; padding: 3px 0; font-size: 16px; font-weight: 700; line-height: 1.3; }
	.toc ul ul { padding-left: 16px; } .toc ul ul a { font-size: 15px; font-weight: 400; }
	.toc ul ul ul { display: none; } /* one column on a phone: the parts, not the parts of the parts */
	.text { font-size: 16px; line-height: 1.6; overflow-wrap: anywhere; }
	.back, .up a { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; }
	.up { margin: 8px 0 -8px; }
	h1 { margin: 12px 0 8px; font-size: 28px; font-weight: 500; line-height: 1.2; }
	.dates { margin: 0 0 12px; font-size: 16px; line-height: 1.6; }
	.end { margin-top: 32px; }
	.text :global(.to-top) { margin: 8px 0 0; font-size: 15px; }
	.text :global(.to-top a) { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; }
	/* Headings: capitals, as in Map Options. Three sizes, and only the big ones have a full line above, so the levels stay apart
	   while scrolling. Each sits nearer its own text than the part before it. */
	.text :global(:is(h2, h3, h4)) { font-weight: 500; line-height: 1.25; text-transform: uppercase; }
	.text :global(h2) { margin: 56px 0 14px; padding-top: 20px; border-top: 3px solid var(--off-white); font-size: 26px; }
	.text :global(h3) { margin: 44px 0 12px; font-size: 20px; font-weight: 700; }
	.text :global(h4) { margin: 32px 0 10px; font-size: 16px; letter-spacing: .06em; }
	.text > :global(:is(h2, section):first-child > h2) { margin-top: 32px; }
	.text :global(p) { margin: 0 0 16px; }
	.text :global(:is(ul, ol)) { margin: 0 0 16px; padding-left: 20px; }
	.text :global(li) { margin-bottom: 8px; } .text :global(li p) { margin: 0; }
	/* a part that folds: its line is the button */
	.text :global(.fold) { border-top: 1px solid var(--line); }
	.text :global(.fold:last-of-type) { border-bottom: 1px solid var(--line); }
	.text :global(.fold > summary) { min-height: 48px; padding: 13px 0; cursor: pointer; }
	.text :global(.fold h4) { display: inline; }
	.text :global(.fold[open]) { padding-bottom: 16px; }
	.text :global(dl) { margin: 0 0 12px; }
	.text :global(dt) { margin-top: 20px; font-weight: 700; } .text :global(dt:first-child) { margin-top: 4px; }
	.text :global(dd) { margin: 4px 0 0; }
	.text :global(dd > p) { margin: 0 0 8px; }
	/* room for two columns: one organization in each on About; a short list in two halves on the page under it */
	@media (min-width: 600px) and (max-width: 1023px) {
		.toc > ul:has(.has) { display: grid; grid-template-columns: 1fr 1fr; column-gap: 24px; } .toc > ul > li:first-child:not(:has(~ :not(.has))) { grid-column: 1 / -1; }
		.toc > ul:not(:has(.has)) { columns: 2; column-gap: 24px; } .toc li { break-inside: avoid; }
	}
	@media (min-width: 600px) { .toc ul ul ul { display: block; } }
	/* beside the text on a computer, and it stays in sight (as on SLAM) */
	@media (min-width: 1024px) {
		main { display: grid; grid-template-columns: 240px minmax(0, 760px); column-gap: 40px; align-items: start; max-width: 1072px; }
		.top, .text { grid-column: 2; }
		.contents { grid-column: 1; grid-row: 1 / span 2; align-self: stretch; }
		.toc { position: sticky; top: 72px; max-height: calc(100vh - 88px); overflow-y: auto; }
		.toc a { min-height: 32px; }
	}
	/* on paper: black on white, since a browser leaves the dark background out */
	@media print { .page { --grey: var(--white); --off-white: var(--ink); --yellow-orange: var(--ink); } .bars, .toc, .up, .end, .text :global(.to-top) { display: none; } }
</style>
