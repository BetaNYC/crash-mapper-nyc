<script>
	// Desktop: the original layout (nyc-crash-mapper scss/_variables.scss): header over the map, Map Options down the
	// right (300px), stats along the bottom (120px).
	import NavExtras from '../NavExtras.svelte';
	import StatsBar from '../StatsBar.svelte';
	import { shown } from '../panels.js';

	/** @type {{ m: any, logo: string, views: string[][], openModal: (t: string) => void, filters: import('svelte').Snippet<[boolean]>, note: string }} */
	let { m, logo, views, openModal, filters, note } = $props();
	const s = $derived(m.s), showStats = $derived(shown(s.panels, 'stats'));
</script>

<header class="app-header">
	<a class="logo-link" href="https://chekpeds.com" target="_blank" rel="noopener noreferrer"><img class="logo" src={logo} alt="CHEKPEDS logo" /></a>
	<h1 class="header-title">NYC Crash Mapper</h1>
	<ul class="menu" aria-label="Views">
		{#each views as [k, label]}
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
			{@render filters(false)}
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

<style>
	h1 { margin: 0; }
	/* ===== desktop: the original layout and sizes (scss/_variables.scss, components/*.scss) ===== */
	.app-header { position: absolute; top: 8px; left: 10px; height: 48px; z-index: 4; display: flex; align-items: center; gap: 10px;
		padding: 0 14px 0 10px; max-width: calc(100vw - 320px); background: rgba(255, 255, 255, .92); border-radius: 4px; box-shadow: 0 1px 4px rgba(0, 0, 0, .25); }
	.logo { width: 33px; height: 33px; flex: 0 0 33px; display: block; }
	.logo-link { display: block; line-height: 0; }
	.header-title { font-size: clamp(16px, 1.9vw, 26px); font-weight: 400; color: var(--marine-light); text-transform: uppercase; white-space: nowrap; }
	.menu { --menu-pad: clamp(4px, .7vw, 10px); flex: 0 0 auto; display: flex; list-style: none; margin: 0 0 0 6px; padding: 0; gap: clamp(0px, .5vw, 10px); }
	.menu button { border: 0; background: none; padding: 0 var(--menu-pad); font: 400 14px var(--roboto); color: var(--marine-light); cursor: pointer; }
	.menu button:hover { color: var(--marine); }
	.menu button.active { font-weight: 700; }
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
</style>
