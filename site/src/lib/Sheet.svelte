<script>
	// The phone slide-up panel (approved mockups 2026-11-18): Map Options and Stats on the map page,
	// Chart Options on the chart pages (#30). The page draws its own scrim behind it.
	import { onMount, tick } from 'svelte';
	/** @type {{ title: string, onclose: () => void, children: import('svelte').Snippet }} */
	let { title, onclose, children } = $props();

	let closeButton;
	onMount(() => {
		const opener = document.activeElement;
		closeButton.focus();
		return () => {
			if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) opener.focus();
			// The chart pages remove their Options button while the panel is open, and draw a new one after.
			else tick().then(() => { if (document.activeElement === document.body) /** @type {HTMLElement | null} */ (document.querySelector('.fab'))?.focus(); });
		};
	});

	function onkeydown(e) {
		if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog:modal')) onclose();
	}
</script>

<svelte:window {onkeydown} />

<section class="sheet" aria-label={title}>
	<div class="grab"></div>
	<div class="sheet-head"><h2>{title}</h2><button bind:this={closeButton} class="close" aria-label="Close" onclick={onclose}>✕</button></div>
	<div class="sheet-body">{@render children()}</div>
</section>

<style>
	.sheet { position: absolute; left: 0; right: 0; bottom: 0; max-height: 88%; z-index: 9; background: var(--ui-grey); color: var(--off-white);
		border-radius: 16px 16px 0 0; display: flex; flex-direction: column; box-shadow: 0 -4px 14px rgba(0, 0, 0, .35); font-family: var(--roboto); }
	.grab { width: 40px; height: 5px; border-radius: 3px; background: #888; margin: 8px auto 2px; flex: 0 0 auto; }
	.sheet-head { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 0 16px; min-height: 48px; border-bottom: 1px solid var(--off-white); }
	h2 { margin: 0; font-size: 15px; font-weight: 500; text-transform: uppercase; }
	.close { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: transparent;
		border-radius: 6px; color: var(--off-white); font-size: 18px; padding: 0; cursor: pointer; }
	.sheet-body { overflow-y: auto; overflow-x: hidden; padding: 0 16px 24px; }
</style>
