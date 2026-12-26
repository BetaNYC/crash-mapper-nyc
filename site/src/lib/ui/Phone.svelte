<script>
	// Phone (approved mockups 2026-11-18): app bar, stats bar, the Map Options and Stats sheets, the menu.
	// On the chart pages the chart's own app bar takes over (#30); the menu opens over them too.
	import Sheet from '../Sheet.svelte';
	import Stats from '../Stats.svelte';
	import { dayRange } from '../range.js';
	import Drawer from './Drawer.svelte';
	import PhoneBar from './PhoneBar.svelte';
	import SpotCard from './SpotCard.svelte';

	/** @type {{ m: any, views: string[][], openModal: (t: string) => void, filters: import('svelte').Snippet<[boolean]>, note: string }} */
	let { m, views, openModal, filters, note } = $props();
	const s = $derived(m.s);
	const n = (v) => (v ?? 0).toLocaleString();
</script>

{#if s.view === 'map'}
	<div class="top"><PhoneBar open={s.menuOpen} onmenu={() => (s.menuOpen = true)} /></div>
	{#if s.card || s.crash || s.drawing}
		<SpotCard {m} />
	{:else if !s.panels.full}
		<button class="fab" onclick={() => (s.sheetOpen = true)}><i class="sign">⚲</i> Map Options</button>
		{#if !s.panels.stats}
			<button class="show-stats" aria-expanded="false" onclick={() => m.setPanel('stats', true)}>Show stats <i class="sign">▴</i></button>
		{:else}
		<button class="statsbar" aria-expanded={s.statsOpen} onclick={() => (s.statsOpen = true)}>
			{#if s.stats || s.loading.crashes !== null}
				<span class="txt">
					<span class="t1">From {dayRange(s.f.startDate, s.f.endDate, s.maxDate).join(' – ')}</span>
					<span class="t2">{s.stats ? `${n(s.stats.total_crashes)} Total Crashes` : `Loading…${m.loading}`}</span>
					<span class="t3">Fatalities {s.stats ? n(s.stats.persons_killed) : '–'} · Injuries {s.stats ? n(s.stats.persons_injured) : '–'}</span>
				</span>
				<span class="chev" aria-hidden="true">▲</span>
			{:else}<span class="txt">{s.status}</span>{/if}
		</button>
		<button class="fold-bar" aria-label="Hide the stats bar" title="Hide the stats bar" onclick={() => m.setPanel('stats', false)}>▾</button>
		{/if}
	{/if}
	<button class="full-btn phone-full" aria-pressed={s.panels.full} aria-label="Full-screen map"
		title={s.panels.full ? 'Show the panels again' : 'Full-screen map: hide the panels'} onclick={() => m.setPanel('full', !s.panels.full)}>{s.panels.full ? '⤡' : '⤢'}</button>
	<button class="tilt-btn phone-tilt" aria-pressed={s.tilted} aria-label="3D map" title={s.tilted ? 'Back to a flat map' : 'Tilt the map to see the piles in 3D'} onclick={m.toggle3d}>3D</button>
{/if}

{#if s.sheetOpen || s.statsOpen}
	<button class="scrim" aria-label="Close" onclick={() => { s.sheetOpen = s.statsOpen = false; }}></button>
{/if}

{#if s.sheetOpen}
	<Sheet title="Map Options" onclose={() => (s.sheetOpen = false)}>{@render filters(true)}</Sheet>
{/if}

{#if s.statsOpen && (s.stats || s.loading.crashes !== null)}
	<Sheet title="Stats" onclose={() => (s.statsOpen = false)}>
		<Stats stats={s.stats} factors={s.factors} loading={m.loading} startDate={s.f.startDate} endDate={s.f.endDate} maxDate={s.maxDate} {note} />
	</Sheet>
{/if}

{#if s.menuOpen}<Drawer {views} here={s.view} go={m.go} {openModal} onclose={() => (s.menuOpen = false)} />{/if}

<style>
	.fold-bar { width: 44px; height: 44px; display: grid; place-items: center; border: 0; background: none; border-radius: 6px; color: var(--off-white); font-size: 18px; padding: 0; cursor: pointer; }
	/* ===== phone (approved mockups 2026-11-18) ===== */
	.top { position: absolute; z-index: 5; top: 0; left: 0; right: 0; }
	.fab { position: absolute; right: 12px; bottom: 118px; z-index: 6; min-height: 48px; padding: 0 16px; border: 0; border-radius: 24px;
		background: var(--off-white); color: var(--marine); font: 700 14px var(--roboto); text-transform: uppercase; box-shadow: var(--shadow-2); cursor: pointer; }
	.statsbar { position: absolute; left: 0; right: 0; bottom: 0; height: 80px; z-index: 6; background: var(--ui-grey); color: var(--off-white);
		display: flex; align-items: center; padding: 8px 8px 8px 14px; gap: 8px; border: 0; border-top: 1px solid var(--line); text-align: left; font-family: var(--roboto); cursor: pointer; }
	.statsbar .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
	.t1 { font-weight: 500; text-transform: uppercase; font-size: 13px; }
	.t2 { font-weight: 700; font-size: 15px; text-transform: uppercase; }
	.t3 { font-size: 12.5px; opacity: .9; }
	.chev { width: 44px; height: 44px; flex: 0 0 44px; border: 1px solid var(--line); border-radius: 22px; display: grid; place-items: center; font-size: 14px; }
	.scrim { position: absolute; inset: 0; background: var(--veil); z-index: 7; border: 0; padding: 0; }
	.full-btn[aria-pressed='true'], .tilt-btn[aria-pressed='true'] { background: var(--marine); color: var(--off-white); }
	.show-stats { position: absolute; z-index: 3; left: 10px; bottom: 26px; min-height: 30px; padding: 0 12px; border: 0; border-radius: 4px;
		background: var(--ui-grey); color: var(--off-white); font: 500 12px var(--roboto); text-transform: uppercase; box-shadow: var(--shadow); cursor: pointer; }
	:global(.phone) .show-stats { left: 12px; bottom: 16px; min-height: 44px; z-index: 6; }
	:global(.phone.nostats) .fab { bottom: 16px; }
	.statsbar { padding-right: 56px; }
	.fold-bar { position: absolute; z-index: 7; right: 6px; bottom: 18px; }
	.phone-full { position: absolute; z-index: 6; right: 10px; top: 158px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 4px;
		background: var(--off-white); color: var(--marine-light); font-size: 22px; box-shadow: var(--shadow); cursor: pointer; }
	.phone-tilt { position: absolute; z-index: 6; right: 10px; top: 210px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 4px;
		background: var(--off-white); color: var(--marine-light); font: 700 15px var(--roboto); box-shadow: var(--shadow); cursor: pointer; }
	/* a phone on its side: beside the full-screen button, clear of Map Options */
	@media (max-height: 440px) { .phone-tilt { top: 158px; right: 64px; } }
</style>
