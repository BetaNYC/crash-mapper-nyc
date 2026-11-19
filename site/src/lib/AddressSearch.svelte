<script>
	// Address search (new). Same pattern as SLAM v2's AddressSearch (debounce, ignore stale
	// answers), but answered from the City's address file in the browser, not GeoSearch.
	import { query } from './db.js';
	import { parse, searchSQL, BORO_NAME } from './address.js';

	/** @type {{ onpick: (r: any) => void }} */
	let { onpick } = $props();
	let text = $state('');
	let results = $state(/** @type {any[]} */ ([]));
	let message = $state('');
	let active = $state(-1);
	let timer;
	let seq = 0;
	const listId = 'addr-results';

	function oninput() {
		clearTimeout(timer);
		timer = setTimeout(search, 250);
	}

	async function search() {
		const p = parse(text);
		const mine = ++seq;
		if (!p) {
			results = [];
			message = text.trim() ? 'Type a house number, then the street. Example: 250 Broadway' : '';
			return;
		}
		const rows = await query(searchSQL(p));
		if (mine !== seq) return; // a newer search has started
		results = rows;
		active = -1;
		message = rows.length ? '' : 'No match in the City’s address file. Check the house number and street.';
	}

	function pick(r) {
		text = `${r.label}, ${BORO_NAME[r.boro]}`;
		results = [];
		onpick(r);
	}

	function onkeydown(e) {
		if (!results.length) return;
		if (e.key === 'ArrowDown') { active = (active + 1) % results.length; e.preventDefault(); }
		else if (e.key === 'ArrowUp') { active = (active - 1 + results.length) % results.length; e.preventDefault(); }
		else if (e.key === 'Enter') { pick(results[Math.max(active, 0)]); e.preventDefault(); }
		else if (e.key === 'Escape') results = [];
	}
</script>

<div class="search">
	<label for="addr">Search an address</label>
	<div class="field">
		<input id="addr" type="search" autocomplete="off" placeholder="250 Broadway"
			role="combobox" aria-expanded={results.length > 0} aria-controls={listId}
			aria-activedescendant={active >= 0 ? `addr-${active}` : undefined}
			bind:value={text} {oninput} {onkeydown} />
		{#if text}
			<button aria-label="Clear address" onclick={() => { text = ''; results = []; message = ''; }}>✕</button>
		{/if}
	</div>
	{#if results.length}
		<ul id={listId} role="listbox">
			{#each results as r, i}
				<li id="addr-{i}" role="option" aria-selected={i === active}>
					<button class:active={i === active} onclick={() => pick(r)}>
						{r.label}<small>{BORO_NAME[r.boro]} {r.zip}</small>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if message}<p class="msg" role="status">{message}</p>{/if}
</div>

<style>
	label { display: block; font-size: 13px; font-weight: 500; text-transform: uppercase; margin: 14px 0 6px; }
	.field { display: flex; align-items: center; background: var(--off-white); border-radius: 4px; min-height: 48px; padding: 0 4px 0 12px; }
	input { flex: 1; min-width: 0; border: 0; background: transparent; font: 16px var(--roboto); color: #222; height: 44px; outline: none; }
	.field:focus-within { outline: 3px solid var(--yellow-orange); }
	.field button { width: 44px; height: 44px; border: 0; background: transparent; color: #555; font-size: 16px; cursor: pointer; }
	ul { list-style: none; margin: 6px 0 0; padding: 0; background: #4a4a4a; border-radius: 6px; overflow: hidden; }
	li button { display: block; width: 100%; min-height: 48px; text-align: left; border: 0; border-bottom: 1px solid #5a5a5a;
		background: transparent; color: var(--off-white); font: 500 15px var(--roboto); padding: 6px 12px; cursor: pointer; }
	li button:hover, li button.active { background: #5a5a5a; }
	small { display: block; font-size: 12px; font-weight: 400; opacity: .85; }
	.msg { font-size: 13px; margin: 6px 0 0; color: var(--yellow-orange); }
</style>
