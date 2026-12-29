<script>
	// #86: the areas people drew, up to two: name, redraw or remove each one, or draw another.
	// The same block on the map (Map Options) and on the chart pages (Chart Options).
	import { drawn } from './drawn.svelte.js';
	import { MAX_DRAWN, areaName } from './drawn.js';

	/** @type {{ ondraw: (i: number) => void, onchange: () => void, onrename: () => void }} */
	let { ondraw, onchange, onrename } = $props();
</script>

{#each drawn.list as a, i}
	<div class="area">
		<label>Name of area {i + 1}
			<input type="text" maxlength="40" placeholder="Area {i + 1}" autocomplete="off" bind:value={a.name} onchange={onrename} />
		</label>
		<div class="btns">
			<button aria-label="Draw again: {areaName(drawn.list, i)}" onclick={() => ondraw(i)}>Draw again</button>
			<button aria-label="Remove {areaName(drawn.list, i)}" onclick={() => { drawn.list.splice(i, 1); onchange(); }}>Remove</button>
		</div>
	</div>
{/each}
{#if drawn.list.length < MAX_DRAWN}
	<button class="add" onclick={() => ondraw(drawn.list.length)}>{drawn.list.length ? 'Draw a second area' : 'Draw an area'}</button>
{/if}

<style>
	.area { margin: 0 10px 12px 0; }
	label { display: block; font-size: 12px; font-weight: 500; }
	input { display: block; width: 100%; height: 25px; margin: 4px 0 6px; border: 0; border-radius: 4px; padding: 0 6px;
		background: var(--off-white); color: var(--marine); font: 500 12px var(--roboto); }
	input::placeholder { color: var(--hint); opacity: 1; }
	.btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	button { height: 25px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine-light);
		font: 500 12px var(--roboto); letter-spacing: .5px; text-align: left; padding: 0 10px; cursor: pointer; }
	button:hover { background: var(--btn-hover); color: var(--marine); }
	.add { min-width: 150px; }
	/* phones: 44px targets, as the rest of the panel; 16px text so iOS does not zoom */
	:global(.phone) .area { margin-right: 0; }
	:global(.phone) input { height: 44px; font-size: 16px; }
	:global(.phone) button { height: 44px; font-size: 14px; }
	:global(.phone) .add { width: 100%; }
</style>
