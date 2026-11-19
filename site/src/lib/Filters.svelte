<script>
	// The original "Map Options" panel: same sections, labels and order. Desktop shows it as a
	// side panel; phones show it in a bottom sheet with each section folded (details).
	import AddressSearch from './AddressSearch.svelte';
	import { BORO_NAME } from './address.js';

	const AREAS = [
		['citywide', 'Citywide'], ['borough', 'Borough'], ['community_board', 'Community Board'],
		['city_council', 'City Council District'], ['neighborhood', 'Neighborhood (NTA)'],
		['nypd_precinct', 'NYPD Precinct'], ['assembly', 'Assembly District'], ['senate', 'Senate District']
	];
	const VEHICLES = [
		['car', 'Car'], ['truck', 'Truck'], ['motorcycle', 'Motorcycle/Moped'], ['bicycle', 'Bicycle'],
		['suv', 'SUV'], ['busvan', 'Bus-Van'], ['scooter', 'E-Bike-Scoot'], ['other', 'Other / Unspecified']
	];

	/** @type {{ f: any, identifiers: string[], minMonth: string, maxMonth: string, maxDate: string,
	 *   picked: any, folded?: boolean, onchange: () => void, onarea: (geo: string, id?: string) => void,
	 *   onpick: (r: any) => void, ondownload: () => void }} */
	let { f, identifiers, minMonth, maxMonth, maxDate, picked, folded = false, onchange, onarea, onpick, ondownload } = $props();

	function toggleType(group, t) {
		f.filterType[group][t] = !f.filterType[group][t];
		f.filterType.noInjuryFatality = false;
		onchange();
	}
	function toggleNone() {
		f.filterType.noInjuryFatality = !f.filterType.noInjuryFatality;
		if (f.filterType.noInjuryFatality)
			for (const g of ['injury', 'fatality']) for (const t in f.filterType[g]) f.filterType[g][t] = false;
		onchange();
	}
</script>

<AddressSearch {onpick} />
{#if picked}
	<div class="result">
		<div class="addr">{picked.label}</div>
		<div class="meta">{BORO_NAME[picked.boro]}, NY {picked.zip} · Tap one to filter crashes to that area.</div>
		<div class="chips">
			<button class="chip" onclick={() => onarea('borough', picked.borough)}><small>Borough</small>{picked.borough}</button>
			{#if picked.community_board}
				<button class="chip" onclick={() => onarea('community_board', String(picked.community_board))}><small>Community Board</small>{picked.community_board}</button>
			{/if}
			{#if picked.city_council}
				<button class="chip" onclick={() => onarea('city_council', String(picked.city_council))}><small>City Council District</small>{picked.city_council}</button>
			{/if}
		</div>
	</div>
{/if}

<details class="acc" open={!folded}>
	<summary>Filter by Date Range</summary>
	<div class="body sel-grid">
		<label>Start <input type="month" min={minMonth} max={maxMonth} bind:value={f.startDate} onchange={onchange} /></label>
		<label>End <input type="month" min={minMonth} max={maxMonth} bind:value={f.endDate} onchange={onchange} /></label>
	</div>
</details>

<details class="acc" open={!folded}>
	<summary>Filter by Boundary</summary>
	<div class="body">
		<p class="msg">Choose a boundary type, then click an area on the map to filter crashes within that area.</p>
		<div class="btn-grid">
			{#each AREAS as [k, label]}
				<button class="fbtn" class:active={f.geo === k} onclick={() => onarea(k)}>{label}</button>
			{/each}
		</div>
		{#if f.geo !== 'citywide'}
			<label class="pick">Or choose from the list
				<select bind:value={f.identifier} onchange={() => onarea(f.geo, f.identifier)}>
					<option value="">All</option>
					{#each identifiers as id}<option value={id}>{id}</option>{/each}
				</select>
			</label>
		{/if}
	</div>
</details>

<details class="acc" open={!folded}>
	<summary>Filter by Crash Type</summary>
	<div class="body btn-grid">
		{#each ['cyclist', 'motorist', 'pedestrian'] as t}
			<button class="fbtn" class:active={f.filterType.fatality[t]} onclick={() => toggleType('fatality', t)}>{t} fatality</button>
		{/each}
		<button class="fbtn" class:active={f.filterType.noInjuryFatality} onclick={toggleNone}>No Injury / Fatality</button>
		{#each ['cyclist', 'motorist', 'pedestrian'] as t}
			<button class="fbtn" class:active={f.filterType.injury[t]} onclick={() => toggleType('injury', t)}>{t} injury</button>
		{/each}
	</div>
</details>

<details class="acc" open={!folded}>
	<summary>Filter by Vehicle Type Involved</summary>
	<div class="body btn-grid">
		{#each VEHICLES as [k, label]}
			<button class="fbtn" class:active={f.filterVehicle[k]} onclick={() => { f.filterVehicle[k] = !f.filterVehicle[k]; onchange(); }}>{label}</button>
		{/each}
	</div>
</details>

<details class="acc" open={!folded}>
	<summary>Data</summary>
	<div class="body">
		<button class="fbtn full" onclick={ondownload}>Download Data (CSV)</button>
		<p class="msg small">Data through {maxDate}. Source: <a href="https://data.cityofnewyork.us/d/h9gi-nx95">NYC Open Data, Motor Vehicle Collisions – Crashes</a> (NYPD).</p>
	</div>
</details>

<style>
	.result { margin-top: 10px; background: #4a4a4a; border-radius: 6px; padding: 10px 12px; }
	.addr { font-weight: 700; font-size: 15px; }
	.meta { font-size: 12px; opacity: .85; margin: 2px 0 8px; }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; }
	.chip { min-height: 44px; padding: 4px 12px; border-radius: 22px; border: 0; background: var(--off-white); color: var(--marine);
		font: 500 13.5px var(--roboto); text-align: left; line-height: 1.2; cursor: pointer; }
	.chip small { display: block; font-size: 11px; color: #556; font-weight: 400; }
	details.acc { border-bottom: 1px solid var(--off-white); }
	summary { list-style: none; min-height: 48px; display: flex; align-items: center; justify-content: space-between; cursor: pointer;
		text-transform: uppercase; font-weight: 500; font-size: 14px; gap: 8px; }
	summary::-webkit-details-marker { display: none; }
	summary::after { content: '+'; font-size: 20px; width: 24px; text-align: center; }
	details[open] summary::after { content: '–'; }
	.body { padding: 0 0 14px; }
	.msg { font-size: 13px; line-height: 1.4; margin: 0 0 10px; }
	.msg.small { font-size: 11.5px; margin-top: 8px; opacity: .9; }
	.msg a { color: var(--yellow-orange); }
	.btn-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.fbtn { min-height: 44px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine-light);
		font: 500 13.5px var(--roboto); text-transform: capitalize; text-align: left; padding: 6px 10px; cursor: pointer; min-width: 0; }
	.fbtn:hover { background: var(--btn-hover); }
	.fbtn.active { background: var(--yellow-orange); color: var(--marine); }
	.fbtn.full { width: 100%; text-align: center; }
	.sel-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
	label { display: block; font-size: 12.5px; }
	input, select { display: block; width: 100%; min-height: 44px; margin-top: 4px; border: 0; border-radius: 4px;
		background: var(--off-white); color: #222; font: 15px var(--roboto); padding: 0 6px; box-sizing: border-box; min-width: 0; max-width: 100%; }
	.pick { margin-top: 10px; }
</style>
