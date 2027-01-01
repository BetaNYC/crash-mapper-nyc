<script>
	// The top bar of every page on a computer (#155): logo, title and the whole menu. The map and chart pages go on
	// their own (`go`); About is a page of its own, so there each view is a link (its third part).
	// Help moved under About on Noel's ask, 2026-11-19.
	import { asset } from '$app/paths';
	import { ABOUT } from '../state/place.js';

	/** @type {{ views: string[][], here: string, go?: (v: string) => void, openModal: (t: string) => void, float?: boolean }} float: over the map */
	let { views, here, go, openModal, float = false } = $props();
	let open = $state(false);
	const about = $derived(here.startsWith('about'));
</script>

<svelte:window onclick={() => (open = false)} onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<header class={float ? 'app-header' : 'header'}>
	<a class="logo-link" href="https://chekpeds.com" target="_blank" rel="noopener noreferrer"><img class="logo" src={asset('/img/chekpeds-logo.png')} alt="CHEKPEDS logo" /></a>
	{#if about}<span class="header-title">NYC Crash Mapper</span>{:else}<h1 class="header-title">NYC Crash Mapper</h1>{/if}
	<ul class="menu" aria-label="Views">
		{#each views as [k, label, href] (k)}
			<li>{#if href}<a {href} data-sveltekit-reload>{label}</a>
				{:else}<button class:active={here === k} aria-current={here === k ? 'page' : undefined} onclick={() => go?.(k)}>{label}</button>{/if}</li>
		{/each}
		<li class="drop">
			<button class:active={about} aria-current={about ? 'page' : undefined} aria-haspopup="menu" aria-expanded={open} onclick={(e) => { e.stopPropagation(); open = !open; }}>About <i class="sign">▾</i></button>
			{#if open}
				<ul class="dropmenu" role="menu">
					<li><a role="menuitem" href={ABOUT} data-sveltekit-reload>About</a></li>
					<li><button role="menuitem" onclick={() => { open = false; openModal('help'); }}>Help</button></li>
					<li><a role="menuitem" href="{ABOUT}whats-changed/" data-sveltekit-reload>What's changed</a></li>
					<li><a role="menuitem" href="{ABOUT}#disclaimer" data-sveltekit-reload>Disclaimer</a></li>
					<li><a role="menuitem" href="{ABOUT}#copyright" data-sveltekit-reload>Copyright</a></li>
				</ul>
			{/if}
		</li>
		<li><button onclick={() => openModal('share-url')}>Share</button></li>
	</ul>
</header>

<style>
	/* the original's sizes (scss/_variables.scss); the logo, title and menu are at the same spot on every page */
	header { display: flex; align-items: center; gap: 10px; padding: 0 20px; min-width: 0; height: 56px; background: var(--bar); }
	.header { border-bottom: 2px solid var(--line); }
	.app-header { position: absolute; top: 3px; left: 10px; height: 48px; z-index: 4; padding: 0 14px 0 10px; max-width: calc(100vw - 320px); border-radius: 4px; box-shadow: var(--shadow); }
	.logo { width: 33px; height: 33px; flex: 0 0 33px; display: block; }
	.logo-link { display: block; line-height: 0; }
	.header-title { margin: 0; font-size: clamp(16px, 1.9vw, 26px); font-weight: 400; color: var(--marine-light); text-transform: uppercase; white-space: nowrap; }
	.menu { --menu-pad: clamp(4px, .7vw, 10px); flex: 0 0 auto; display: flex; list-style: none; margin: 0 0 0 6px; padding: 0; gap: clamp(0px, .5vw, 10px); }
	button, a { border: 0; background: none; padding: 0 var(--menu-pad); font: 400 14px var(--roboto); color: var(--marine-light); text-decoration: none; white-space: nowrap; cursor: pointer; }
	button:hover, a:hover { color: var(--marine); }
	.logo-link { padding: 0; }
	.active { font-weight: 700; }
	.drop { position: relative; }
	.dropmenu { position: absolute; top: calc(100% + 10px); left: 0; z-index: 10; list-style: none; margin: 0; padding: 4px 0; background: var(--bar); border-radius: 4px; box-shadow: var(--shadow-2); min-width: 140px; }
	.dropmenu :is(button, a) { display: block; width: 100%; text-align: left; padding: 8px 14px; }
	.dropmenu :is(button, a):hover { background: var(--off-white); }
	/* Narrow windows: the title words give way so the menu fits (#44, #46). The logo stays, and screen readers still get the title. */
	@media (max-width: 1180px) { .header-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
</style>
