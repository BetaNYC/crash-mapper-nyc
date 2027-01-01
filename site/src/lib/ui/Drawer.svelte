<script>
	// The menu of every page on a phone (#155). A native dialog: Escape closes it, Tab stays in it. However it closes, the
	// focus goes back to the menu button: the browser does that only when it closes the dialog itself, not when the dialog goes away.
	import { tick } from 'svelte';
	import { asset } from '$app/paths';
	import { ABOUT } from '../state/place.js';

	/** @type {{ views: string[][], here: string, go?: (v: string) => void, openModal: (t: string) => void, onclose: () => void }} views: as in TopBar */
	let { views, here, go, openModal, onclose } = $props();
	function modal(/** @type {HTMLDialogElement} */ node) {
		node.showModal();
		return { destroy() {
			node.close();
			tick().then(() => { if (document.activeElement === document.body) /** @type {HTMLElement | null} */ (document.querySelector('button[aria-label="Menu"]'))?.focus({ preventScroll: true }); });
		} };
	}
	/** A click beside the menu closes it. */
	const beside = (e) => { if (e.target === e.currentTarget && e.clientX > e.currentTarget.getBoundingClientRect().right) onclose(); };
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Escape closes it too) -->
<dialog class="drawer" aria-label="Menu" use:modal onclick={beside} {onclose}>
	<nav aria-label="Menu">
	<div class="dhead">
		<button aria-label="Close menu" onclick={onclose}>✕</button>
		<img src={asset('/img/chekpeds-logo.png')} alt="" /><span>NYC Crash Mapper</span>
	</div>
	<ul>
		{#each views as [k, label, href] (k)}
			<li>{#if href}<a {href} data-sveltekit-reload>{label}</a>
				{:else}<button class:active={here === k} aria-current={here === k ? 'page' : undefined} onclick={() => go?.(k)}>{label}</button>{/if}</li>
		{/each}
		<li class="sep"></li>
		<li><a class:active={here.startsWith('about')} aria-current={here === 'about' ? 'page' : undefined} href={ABOUT} onclick={onclose} data-sveltekit-reload>About</a></li>
		<li><a href="{ABOUT}whats-changed/" onclick={onclose} data-sveltekit-reload>What's changed</a></li>
		<li><a href="{ABOUT}#disclaimer" onclick={onclose} data-sveltekit-reload>Disclaimer</a></li>
		<li><a href="{ABOUT}#copyright" onclick={onclose} data-sveltekit-reload>Copyright</a></li>
		<li><button onclick={() => openModal('help')}>Help</button></li>
		<li><button onclick={() => openModal('share-url')}>Share</button></li>
	</ul>
	</nav>
</dialog>

<style>
	/* over everything, the chart pages too; a short phone scrolls it, with the close button in sight */
	.drawer { position: fixed; inset: 0 auto 0 0; width: min(280px, 84%); height: 100%; max-height: none; margin: 0; padding: 0; border: 0; overflow-y: auto;
		overscroll-behavior: contain; background: var(--bar); box-shadow: var(--shadow-2); }
	.drawer::backdrop { background: var(--veil); }
	.dhead { position: sticky; top: 0; z-index: 1; background: var(--bar); height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 1px solid var(--bar-line); }
	.dhead button { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: none; border-radius: 6px; color: var(--marine); font-size: 22px; padding: 0; cursor: pointer; }
	.dhead img { width: 30px; height: 30px; flex: 0 0 30px; }
	.dhead span { font-size: 15px; color: var(--marine-light); text-transform: uppercase; white-space: nowrap; }
	ul { list-style: none; margin: 0; padding: 8px 0; }
	li :is(button, a) { text-decoration: none; display: flex; flex-direction: column; justify-content: center; width: 100%; min-height: 52px; padding: 0 20px; border: 0;
		border-left: 4px solid transparent; background: none; text-align: left; color: var(--marine-light); font: 17px var(--roboto); cursor: pointer; }
	li .active { font-weight: 700; color: var(--marine); border-left-color: var(--yellow-orange); background: var(--off-white); }
	.sep { height: 1px; background: var(--bar-line); margin: 6px 16px; }
</style>
