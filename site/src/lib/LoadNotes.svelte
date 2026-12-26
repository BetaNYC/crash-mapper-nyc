<script>
	// What is still loading, and what did not load, over the map. One line each; "Try again" asks again.
	/** @type {{ notes: { text: string, retry?: () => void, button?: string }[] }} */
	let { notes } = $props();
</script>

<div class="notes" role="status">
	{#each notes as n, i (i)}
		<p class:failed={n.retry}>{n.text}{#if n.retry}{' '}<button onclick={n.retry}>{n.button ?? 'Try again'}</button>{/if}</p>
	{/each}
</div>

<style>
	/* over a chart page too: new data can come out there */
	:global(.app:has(.chart-app)) .notes { z-index: 11; }
	.notes { position: absolute; z-index: 5; top: 66px; left: 50%; transform: translateX(-50%); display: grid; gap: 6px; justify-items: center;
		width: max-content; max-width: min(420px, calc(100vw - 32px)); pointer-events: none; }
	/* clear of the Map Options panel */
	:global(.app:not(.phone)) .notes { left: calc((100vw - 310px) / 2); max-width: min(420px, calc(100vw - 342px)); }
	/* a phone: under the Legend button, left of the map's own buttons */
	:global(.app.phone) .notes { top: 116px; left: 12px; transform: none; justify-items: start; max-width: calc(100vw - 84px); }
	/* and over an open sheet, above its title: a press in the sheet can fail too */
	:global(.app.phone:has(.sheet)) .notes { top: 4px; z-index: 11; }
	p { margin: 0; padding: 7px 12px; border-radius: 4px; background: var(--ui-grey); color: var(--off-white); font-size: 14px; line-height: 1.4;
		box-shadow: 0 1px 4px rgba(0, 0, 0, .3); font-variant-numeric: tabular-nums; pointer-events: auto; }
	/* a quick answer never flashes a note */
	p:not(.failed) { animation: show 0s .5s both; }
	@keyframes show { from { visibility: hidden; } }
	button { min-height: 32px; margin-left: 6px; padding: 0 12px; border: 0; border-radius: 4px; background: var(--yellow-orange); color: var(--marine);
		font: 700 13px var(--roboto); cursor: pointer; }
	:global(.phone) button { min-height: 44px; }
</style>
