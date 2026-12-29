<script>
	// Address search (new). Same pattern as SLAM v2's AddressSearch (debounce, ignore stale
	// answers), but answered from the City's address file in the browser, not GeoSearch.
	import { addressFile, parse, searchAddresses, typedNumber, addressName, BORO_NAME } from './address.js';
	import { getOne } from './data/store.js';

	/** @type {{ picked: any, onpick: (r: any) => void }} picked: the address on the map, also from a link (#159); onpick(null) clears it */
	let { picked, onpick } = $props();
	let text = $state('');
	let results = $state(/** @type {any[]} */ ([]));
	let message = $state('');
	let failed = $state(false);
	let active = $state(-1);
	let timer;
	let seq = 0;
	const listId = 'addr-results';
	$effect(() => { text = picked ? addressName(picked) : ''; });

	function oninput() {
		clearTimeout(timer);
		if (!text.trim()) return clear();
		timer = setTimeout(search, 250);
		const num = typedNumber(text); // its file can load while the street is typed
		if (num) getOne(addressFile(num)).catch(() => {});
	}

	async function search() {
		const p = parse(text);
		const mine = ++seq;
		if (!p) {
			results = [];
			failed = false;
			message = text.trim() ? 'Type a house number, then the street. Example: 250 Broadway' : '';
			return;
		}
		failed = false;
		const slow = setTimeout(() => { if (mine === seq) message = 'Getting the City’s address file…'; }, 600); // never sit silent
		let rows;
		try {
			rows = searchAddresses(await getOne(addressFile(p.num)), p);
		} catch {
			if (mine !== seq) return;
			results = [];
			message = 'The City’s address file did not load.';
			failed = true;
			return;
		} finally { clearTimeout(slow); }
		if (mine !== seq) return; // a newer search has started
		results = rows;
		active = -1;
		message = rows.length ? '' : 'No match in the City’s address file. Check the house number and street.';
	}

	function clear() {
		clearTimeout(timer);
		seq++; // a search still on its way does not come back
		text = ''; results = []; message = ''; failed = false;
		if (picked) onpick(null);
	}
	function pick(r) {
		text = addressName(r);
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
			<button aria-label="Clear address" onclick={clear}>✕</button>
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
	{#if message}<p class="msg" role="status">{message}{#if failed}{' '}<button class="link" onclick={search}>Try again</button>{/if}</p>{/if}
</div>

<style>
	/* Desktop: sized like the other Map Options controls (25-32px). Phones keep 44-48px targets. */
	label { display: block; font-size: 14px; font-weight: 500; text-transform: uppercase; margin: 10px 0 6px; }
	.field { display: flex; align-items: center; background: var(--off-white); border-radius: 4px; min-height: 30px; padding: 0 2px 0 8px; margin-right: 10px; }
	input { flex: 1; min-width: 0; border: 0; background: transparent; font: 13px var(--roboto); color: var(--marine); height: 30px; outline: none; }
	.field:focus-within { outline: 2px solid var(--yellow-orange); }
	.field button { width: 28px; height: 28px; border: 0; background: transparent; color: var(--hint); font-size: 13px; cursor: pointer; }
	ul { list-style: none; margin: 6px 10px 0 0; padding: 0; background: var(--grey-2); border-radius: 6px; overflow: hidden; }
	li button { display: block; width: 100%; min-height: 36px; text-align: left; border: 0; border-bottom: 1px solid var(--grey-3);
		background: transparent; color: var(--off-white); font: 500 13px var(--roboto); padding: 5px 10px; cursor: pointer; }
	li button:hover, li button.active { background: var(--grey-3); }
	small { display: block; font-size: 11px; font-weight: 400; opacity: .85; }
	.msg { font-size: 12px; margin: 6px 10px 0 0; color: var(--yellow-orange); }

	:global(.phone) label { font-size: 13px; margin: 14px 0 6px; }
	:global(.phone) .field { min-height: 48px; padding: 0 4px 0 12px; margin-right: 0; }
	:global(.phone) input { font-size: 16px; height: 44px; }
	:global(.phone) .field button { width: 44px; height: 44px; font-size: 16px; }
	:global(.phone) ul, :global(.phone) .msg { margin-right: 0; }
	:global(.phone) li button { min-height: 48px; font-size: 15px; padding: 6px 12px; }
	:global(.phone) small { font-size: 12px; }
</style>
