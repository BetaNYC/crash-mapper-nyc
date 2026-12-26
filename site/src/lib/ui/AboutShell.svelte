<script>
	// What About and the page under it share (#154): the header, "On this page", the way back, and the look of the text.
	// Every link to the map is a full page load: the map page starts from its link, and the visit counter counts pages as it loads.
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import { ABOUT, keptPlace } from '../state/place.js';

	/** @type {{ title: string, under?: boolean, toc: any[][], children: import('svelte').Snippet }} toc: [id, words, 1 when it is inside the one before] */
	let { title, under = false, toc, children } = $props();
	const NAMES = { trend: 'Trend', vehicle: 'Vehicle', compare: 'Compare', rank: 'Rank' };
	let here = $state('');
	const to = $derived(NAMES[new URLSearchParams(here.replace(/^[^?]*\?/, '')).get('view') ?? ''] ?? 'the map');
	onMount(() => { here = keptPlace()?.here ?? ''; });
</script>

<svelte:head><title>{under ? `${title} | NYC Crash Mapper` : title}</title></svelte:head>

{#snippet back()}<a class="back" href="{asset('/')}{here}" data-sveltekit-reload><span aria-hidden="true">←</span> Back to {to}</a>{/snippet}

<div class="page">
	<header>
		<a class="logo" href="https://chekpeds.com" target="_blank" rel="noopener noreferrer"><img src={asset('/img/chekpeds-logo.png')} alt="CHEKPEDS logo" /></a>
		<span class="name">NYC Crash Mapper</span>
		{@render back()}
	</header>
	<main>
		<div class="top">
			{#if under}<p class="up"><a href={ABOUT} data-sveltekit-reload><span aria-hidden="true">←</span> About NYC Crash Mapper</a></p>{/if}
			<h1>{title}</h1>
		</div>
		<nav class="toc" aria-labelledby="on-this-page">
			<h2 id="on-this-page">On this page</h2>
			<ul>{#each toc as [id, words, inside] (id)}<li class:inside><a href="#{id}">{words}</a></li>{/each}</ul>
		</nav>
		<div class="text">
			{@render children()}
			<p class="end">{@render back()}</p>
		</div>
	</main>
</div>

<style>
	:global(html) { scroll-padding-top: 72px; } /* a #link, or what gets the focus, stops below the header */
	.page { min-height: 100%; background: #fff; }
	header { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 10px; height: 56px; padding: 0 16px; background: #fafafa; border-bottom: 1px solid #d8d8d8; }
	.logo { flex: 0 0 auto; line-height: 0; } .logo img { width: 33px; height: 33px; }
	.name { flex: 1; min-width: 0; font-size: clamp(15px, 1.9vw, 24px); color: var(--title); text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.back { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 14px; border-radius: 4px; background: var(--yellow-orange);
		color: var(--marine); font: 500 14px var(--roboto); text-decoration: none; white-space: nowrap; }
	.back:hover { background: var(--btn-hover); }
	main { max-width: 760px; margin: 0 auto; padding: 0 16px 40px; }
	.toc { margin: 16px 0; padding: 12px 16px; border-top: 3px solid var(--orange-red); background: var(--off-white); }
	.toc h2 { margin: 0; font: 700 16px var(--roboto); color: var(--marine); }
	.toc ul { list-style: none; margin: 0; padding: 0; }
	.toc a { display: flex; align-items: center; min-height: 44px; padding: 3px 0; font: 500 15px/1.3 var(--roboto); }
	.toc .inside a { padding-left: 16px; font-weight: 400; }
	.text { font: 16px/1.6 var(--poppins); overflow-wrap: anywhere; }
	main :global(a:not(.back)) { color: var(--marine); }
	.up { margin: 8px 0 -8px; } .up a { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; }
	h1 { margin: 20px 0 8px; font: 500 28px/1.2 var(--roboto); color: var(--marine); }
	.end { margin-top: 32px; }
	.text :global(h2) { margin: 32px 0 6px; padding-top: 12px; border-top: 1px solid #d8d8d8; font: 700 22px/1.3 var(--roboto); color: var(--marine); }
	.text :global(h3) { margin: 24px 0 4px; font: 700 17px/1.3 var(--roboto); color: var(--marine); }
	.text :global(p) { margin: 0 0 12px; }
	.text :global(ul) { margin: 0 0 12px; padding-left: 20px; }
	.text :global(li) { margin-bottom: 6px; } .text :global(li p) { margin: 0; }
	.text :global(dl) { margin: 0 0 12px; }
	.text :global(dt) { margin-top: 12px; font-weight: 600; }
	.text :global(dd) { margin: 2px 0 0; }
	@media (max-width: 1023px) { .toc ul { columns: 2; column-gap: 12px; } .toc li { break-inside: avoid; } }
	/* beside the text on a computer, and it stays in sight (as on SLAM) */
	@media (min-width: 1024px) {
		main { display: grid; grid-template-columns: 240px minmax(0, 760px); column-gap: 40px; align-items: start; max-width: 1072px; }
		.top, .text { grid-column: 2; }
		.toc { grid-column: 1; grid-row: 1 / span 2; position: sticky; top: 72px; max-height: calc(100vh - 88px); overflow-y: auto; }
		.toc a { min-height: 32px; }
	}
	@media print { header, .toc, .end { display: none; } }
</style>
