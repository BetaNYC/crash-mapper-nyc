<script>
	// Phone (approved mockups 2026-11-18): app bar, stats bar, the Map Options and Stats sheets, the menu.
	// On the chart pages the chart's own app bar takes over (#30); the menu opens over them too.
	import { tick } from 'svelte';
	import { ABOUT } from '../state/place.js';
	import Sheet from '../Sheet.svelte';
	import Stats from '../Stats.svelte';
	import { dayRange } from '../range.js';
	import SpotCard from './SpotCard.svelte';

	/** @type {{ m: any, logo: string, views: string[][], openModal: (t: string) => void, filters: import('svelte').Snippet<[boolean]>, note: string }} */
	let { m, logo, views, openModal, filters, note } = $props();
	const s = $derived(m.s);
	const n = (v) => (v ?? 0).toLocaleString();
	/** A native dialog: Escape closes it, Tab stays in it. However it closes, the focus goes back to the menu button:
	 * the browser does that only when it closes the dialog itself, not when the dialog goes away. */
	function modal(/** @type {HTMLDialogElement} */ node) {
		node.showModal();
		return { destroy() {
			node.close();
			tick().then(() => { if (document.activeElement === document.body) /** @type {HTMLElement | null} */ (document.querySelector('button[aria-label="Menu"]'))?.focus({ preventScroll: true }); });
		} };
	}
	/** A click beside the menu closes it. */
	const beside = (e) => { if (e.target === e.currentTarget && e.clientX > e.currentTarget.getBoundingClientRect().right) s.menuOpen = false; };
</script>

{#if s.view === 'map'}
	<header class="appbar">
		<button class="iconbtn menu-btn" aria-label="Menu" aria-expanded={s.menuOpen} onclick={() => (s.menuOpen = true)}>☰</button>
		<img class="logo" src={logo} alt="CHEKPEDS logo" />
		<h1 class="apptitle">NYC Crash Mapper</h1>
	</header>
	{#if s.card || s.crash || s.drawing}
		<SpotCard {m} />
	{:else if !s.panels.full}
		<button class="fab" onclick={() => (s.sheetOpen = true)}>⚲ Map Options</button>
		{#if !s.panels.stats}
			<button class="show-stats" aria-expanded="false" onclick={() => m.setPanel('stats', true)}>Show stats ▴</button>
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
		<button class="iconbtn light fold-bar" aria-label="Hide the stats bar" title="Hide the stats bar" onclick={() => m.setPanel('stats', false)}>▾</button>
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

{#if s.menuOpen}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Escape closes it too) -->
	<dialog class="drawer" aria-label="Menu" use:modal onclick={beside} onclose={() => (s.menuOpen = false)}>
		<nav aria-label="Menu">
		<div class="dhead">
			<button class="iconbtn" aria-label="Close menu" onclick={() => (s.menuOpen = false)}>✕</button>
			<img class="logo" src={logo} alt="" /><span class="apptitle small">NYC Crash Mapper</span>
		</div>
		<ul>
			{#each views as [k, label]}
				<li><button class:active={s.view === k} aria-current={s.view === k ? 'page' : undefined} onclick={() => m.go(k)}>{label}</button></li>
			{/each}
			<li class="sep"></li>
			<li><a href={ABOUT} data-sveltekit-reload>About</a></li>
			<li><a href="{ABOUT}#disclaimer" data-sveltekit-reload>Disclaimer</a></li>
			<li><a href="{ABOUT}#copyright" data-sveltekit-reload>Copyright</a></li>
			<li><button onclick={() => openModal('help')}>Help</button></li>
			<li><button onclick={() => openModal('share-url')}>Share</button></li>
		</ul>
		</nav>
	</dialog>
{/if}

<style>
	h1 { margin: 0; }
	.logo { width: 33px; height: 33px; flex: 0 0 33px; display: block; }
	.iconbtn { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: transparent;
		border-radius: 6px; color: var(--marine); font-size: 22px; padding: 0; cursor: pointer; }
	.iconbtn.light { color: var(--off-white); font-size: 18px; }
	/* ===== phone (approved mockups 2026-11-18) ===== */
	.appbar { position: absolute; z-index: 5; top: 0; left: 0; right: 0; height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 8px;
		background: rgba(250, 250, 250, .96); border-bottom: 1px solid #d8d8d8; }
	.apptitle { font-size: 19px; font-weight: 400; color: var(--title); text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
	.apptitle.small { font-size: 15px; }
	.appbar .logo, .dhead .logo { width: 30px; height: 30px; flex: 0 0 30px; }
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
	/* over everything, the chart pages too; a short phone scrolls it, with the close button in sight */
	.drawer { position: fixed; inset: 0 auto 0 0; width: min(280px, 84%); height: 100%; max-height: none; margin: 0; padding: 0; border: 0; overflow-y: auto;
		overscroll-behavior: contain; background: #fafafa; box-shadow: 2px 0 12px rgba(0, 0, 0, .4); }
	.drawer::backdrop { background: rgba(0, 0, 0, .45); }
	.dhead { position: sticky; top: 0; z-index: 1; background: #fafafa; height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 1px solid #ddd; }
	.drawer ul { list-style: none; margin: 0; padding: 8px 0; }
	.drawer li :is(button, a) { text-decoration: none; display: flex; flex-direction: column; justify-content: center; width: 100%; min-height: 52px; padding: 0 20px; border: 0;
		border-left: 4px solid transparent; background: none; text-align: left; color: var(--title); font: 17px var(--roboto); cursor: pointer; }
	.drawer li button.active { font-weight: 700; color: var(--marine); border-left-color: var(--yellow-orange); background: #fff6d9; }
	.drawer .sep { height: 1px; background: #e2e2e2; margin: 6px 16px; }
	.full-btn[aria-pressed='true'], .tilt-btn[aria-pressed='true'] { background: var(--marine); color: var(--off-white); }
	.show-stats { position: absolute; z-index: 3; left: 10px; bottom: 26px; min-height: 30px; padding: 0 12px; border: 0; border-radius: 4px;
		background: var(--ui-grey); color: var(--off-white); font: 500 12px var(--roboto); text-transform: uppercase; box-shadow: 0 1px 4px rgba(0, 0, 0, .3); cursor: pointer; }
	:global(.phone) .show-stats { left: 12px; bottom: 16px; min-height: 44px; z-index: 6; }
	:global(.phone.nostats) .fab { bottom: 16px; }
	.statsbar { padding-right: 56px; }
	.fold-bar { position: absolute; z-index: 7; right: 6px; bottom: 18px; }
	.phone-full { position: absolute; z-index: 6; right: 10px; top: 158px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 4px;
		background: #fff; color: #333; font-size: 22px; box-shadow: 0 0 0 2px rgba(0, 0, 0, .1); cursor: pointer; }
	.phone-tilt { position: absolute; z-index: 6; right: 10px; top: 210px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 4px;
		background: #fff; color: #333; font: 700 15px var(--roboto); box-shadow: 0 0 0 2px rgba(0, 0, 0, .1); cursor: pointer; }
	/* a phone on its side: beside the full-screen button, clear of Map Options */
	@media (max-height: 440px) { .phone-tilt { top: 158px; right: 64px; } }
</style>
