<script>
	// The top bar of every page on a phone (approved mockups 2026-11-18, #155): the menu button, the logo and the title.
	import { asset } from '$app/paths';
	/** @type {{ page?: string, open: boolean, onmenu?: () => void }} page: its name, before the site's */
	let { page = '', open, onmenu } = $props();
</script>

{#snippet title()}{#if page}{page}<small>&nbsp;· NYC Crash Mapper</small>{:else}NYC Crash Mapper{/if}{/snippet}

<header class="appbar">
	<button class="menu-btn" aria-label="Menu" aria-expanded={open} onclick={onmenu}>☰</button>
	<img src={asset('/img/chekpeds-logo.png')} alt="CHEKPEDS logo" />
	<!-- About has a heading of its own -->
	{#if page === 'About'}<span class="apptitle">{@render title()}</span>{:else}<h1 class="apptitle">{@render title()}</h1>{/if}
</header>

<style>
	header { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 8px; background: var(--bar); border-bottom: 1px solid var(--bar-line); min-width: 0; }
	button { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: none; border-radius: 6px; color: var(--marine); font-size: 22px; padding: 0; cursor: pointer; }
	img { width: 30px; height: 30px; flex: 0 0 30px; display: block; }
	.apptitle { margin: 0; font-size: 19px; font-weight: 400; color: var(--marine-light); text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
	small { font-size: 14px; }
</style>
