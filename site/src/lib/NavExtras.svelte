<script>
	// The end of the top menu, on the map and chart pages: About (with Help, Disclaimer and
	// Copyright under it; Help moved in on Noel's ask, 2026-11-19) and Share. These used to sit at the foot of Map Options, where they covered
	// the last filter (Noel's review, 2026-11-19).
	/** @type {{ openModal: (t: string) => void }} */
	let { openModal } = $props();
	let open = $state(false);
	const pick = (t) => { open = false; openModal(t); };
</script>

<svelte:window onclick={() => (open = false)} onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<li class="drop">
	<button aria-haspopup="menu" aria-expanded={open} onclick={(e) => { e.stopPropagation(); open = !open; }}>About ▾</button>
	{#if open}
		<ul class="dropmenu" role="menu">
			<li><button role="menuitem" onclick={() => pick('about')}>About</button></li>
			<li><button role="menuitem" onclick={() => pick('help')}>Help</button></li>
			<li><button role="menuitem" onclick={() => pick('disclaimer')}>Disclaimer</button></li>
			<li><button role="menuitem" onclick={() => pick('copyright')}>Copyright</button></li>
		</ul>
	{/if}
</li>
<li><button onclick={() => openModal('share-url')}>Share</button></li>

<style>
	/* match the menu buttons around it (map header and chart header) */
	button { border: 0; background: none; padding: 0 var(--menu-pad, 10px); font: 400 14px var(--roboto); color: var(--marine-light); cursor: pointer; white-space: nowrap; }
	button:hover { color: var(--marine); }
	.drop { position: relative; }
	.dropmenu { position: absolute; top: calc(100% + 10px); left: 0; z-index: 10; list-style: none; margin: 0; padding: 4px 0;
		background: #fff; border-radius: 4px; box-shadow: 0 2px 8px rgba(0, 0, 0, .25); min-width: 140px; }
	.dropmenu button { display: block; width: 100%; text-align: left; padding: 8px 14px !important; }
	.dropmenu button:hover { background: var(--off-white) !important; }
</style>
