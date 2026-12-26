<script>
	// The original "Map Options" panel (nyc-crash-mapper src/components/OptionsFilters): same
	// sections, labels, order and two-column lists. Desktop shows it in the right-hand panel;
	// phones show it in a bottom sheet with each section folded (details).
	import { ABOUT } from './state/place.js';
	import AddressSearch from './AddressSearch.svelte';
	import BoardIx from './BoardIx.svelte';
	import { areaLabel } from './areas.js';
	import { boardId } from './boardix.js';
	import { BORO_NAME } from './address.js';
	import { pickPrompt } from './combo.js';
	import AreaCombo from './AreaCombo.svelte';
	import DrawnAreas from './DrawnAreas.svelte';
	import { drawn } from './drawn.svelte.js';
	import { ixWords } from './ixlist.js';
	import { ix } from './ixstate.svelte.js';
	import * as SM from './summons.js';
	import * as IJ from './injuries.js';
	import * as ST from './stations.js';

	const AREAS = [
		['citywide', 'Citywide'], ['borough', 'Borough'], ['community_board', 'Community Board'],
		['city_council', 'City Council District'], ['neighborhood', 'Neighborhood (NTA)'],
		['nypd_precinct', 'NYPD Precinct'], ['assembly', 'Assembly District'], ['senate', 'Senate District'],
		['intersection', 'Intersection']
	];
	// FilterByVehicle.js: two lists
	const VEHICLES = [
		[['car', 'Car'], ['truck', 'Truck'], ['motorcycle', 'Motorcycle/Moped'], ['bicycle', 'Bicycle']],
		[['suv', 'SUV'], ['busvan', 'Bus-Van'], ['scooter', 'E-Bike-Scoot'], ['other', 'Other / Unspecified']]
	];
	const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
		'September', 'October', 'November', 'December'];

	/** @type {{ f: any, identifiers: { id: string, label: string }[], minMonth: string, maxMonth: string, maxDate: string,
	 *   picked: any, folded?: boolean, onchange: () => void, onarea: (geo: string, id?: string) => void,
	 *   onpick: (r: any) => void, ondownload: () => void, drawing?: boolean, oncancel?: () => void,
	 *   ondraw?: (i: number) => void, ondrawn?: () => void, onrename?: () => void,
	 *   pk?: { on: boolean, meta: any, off: string[], line: string, busy: boolean },
	 *   onparking?: () => void, onparkingtype?: (t: string) => void, onrank?: () => void,
	 *   onfly?: (r: any) => void, sm?: { on: boolean, meta: any, off: string[], line: string, busy: boolean },
	 *   onsummons?: () => void, onsummonstype?: (t: any) => void, sh?: { line: string },
	 *   top?: boolean, ontop?: () => void, ij?: { on: boolean, line: string, busy: boolean }, oninjuries?: () => void }} */
	let { f, identifiers, minMonth, maxMonth, maxDate, picked, folded = false, onchange, onarea, onpick, ondownload,
		drawing = false, oncancel = () => {}, ondraw = () => {}, ondrawn = () => {}, onrename = () => {}, pk = { on: false, meta: null, off: [], line: '', busy: false },
		onparking = () => {}, onparkingtype = () => {}, onrank = () => {}, onfly,
		sm = { on: false, meta: null, off: [], line: '', busy: false }, onsummons = () => {}, onsummonstype = () => {},
		sh = { line: '' }, top = false, ontop = () => {}, ij = { on: false, line: '', busy: false }, oninjuries = () => {} } = $props();
	const fmt = (v) => (v ?? 0).toLocaleString('en-US');
	const monthName = (m) => (m ? `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}` : '');
	let board = $derived(f.geo === 'community_board' ? boardId(f.identifier) : '');
	let w = $derived(ixWords(ix.m));

	let years = $derived.by(() => {
		if (!minMonth || !maxMonth) return [];
		const out = [];
		for (let y = +maxMonth.slice(0, 4); y >= +minMonth.slice(0, 4); y--) out.push(y);
		return out;
	});
	const ym = (s) => (s ? [+s.slice(0, 4), +s.slice(5, 7)] : [0, 0]);
	const pad = (m) => String(m).padStart(2, '0');

	/** A month the data does not have cannot be picked: the menu would show it over another month's numbers. */
	const inData = (y, m) => { const v = `${y}-${pad(m)}`; return v >= minMonth && v <= maxMonth; };

	/** MonthYearSelector: change the year or month of the start or end date, kept inside the data. */
	function setDate(which, part, value) {
		let [y, m] = ym(f[which]);
		if (part === 'year') y = +value; else m = +value;
		let v = `${y}-${pad(m)}`;
		if (v < minMonth) v = minMonth;
		if (v > maxMonth) v = maxMonth;
		f[which] = v;
		if (f.startDate > f.endDate) f[which === 'startDate' ? 'endDate' : 'startDate'] = v;
		onchange();
	}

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

	/** A section starts folded on a phone and open on a computer, and opens when its switch turns on. Else it stays as
	 * the person left it. Not `open={…}`: Svelte writes that again when any button beside it changes. */
	const section = (on = () => false) => (/** @type {HTMLDetailsElement} */ el) => {
		const lit = $derived(on());
		if (!folded) el.open = true;
		$effect(() => { if (lit) el.open = true; });
	};
</script>

<div class="filters">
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

	<details class="acc" {@attach section()}>
		<summary>Filter by Date Range</summary>
		<div class="body dates">
			{#each [['startDate', 'Start'], ['endDate', 'End']] as [which, prefix]}
				{@const [y, m] = ym(f[which])}
				<label>{prefix} Year
					<select value={y} onchange={(e) => setDate(which, 'year', e.currentTarget.value)}>
						{#each years as yr}<option value={yr}>{yr}</option>{/each}
					</select>
				</label>
				<label>{prefix} Month
					<select value={m} onchange={(e) => setDate(which, 'month', e.currentTarget.value)}>
						{#each MONTHS as name, i}<option value={i + 1} disabled={!inData(y, i + 1)}>{name}</option>{/each}
					</select>
				</label>
			{/each}
		</div>
	</details>

	<details class="acc" {@attach section()}>
		<summary>Filter by Boundary</summary>
		<div class="body">
			<p class="msg">Choose a boundary type, then click an area on the map to filter crashes within that area.</p>
			<ul class="list one">
				{#each AREAS as [k, label]}
					<li><button class="fbtn" class:active={f.geo === k} aria-pressed={f.geo === k} onclick={() => onarea(k)}>{label}</button></li>
				{/each}
				<li><button class="fbtn" class:active={f.geo === 'custom'} aria-pressed={f.geo === 'custom'} onclick={() => onarea('custom')}>Custom</button></li>
			</ul>
			{#if f.geo === 'intersection' && w}
				<!-- #65: what the list is. Not CHEKPEDS's text; theirs said "The 500 most dangerous intersections over last 2 years." -->
				<p class="msg small ix-note">The 500 intersections with the most crashes that injured or killed someone, {w.start} to {w.end}.
					Each one covers the street within 90 feet of the corner; zoom in to see the circles. The crash numbers shown are for the
					dates you pick above, not for the dates used to pick the list. List built {w.built}, rebuilt every year.
					<a href="{ABOUT}#the-500" data-sveltekit-reload>About this list</a>
					<!-- #108: the 500 are already ranked as cards on Rank; a tester could not find them -->
					<button class="linkish" onclick={onrank}>See them ranked</button></p>
			{/if}
			{#if f.geo === 'custom'}
				<p class="msg custom">{drawing ? 'Click the map to add points. Click the first point, or double-click, to finish.'
					: drawn.list.length ? `Showing crashes inside your ${drawn.list.length > 1 ? 'two areas, added together' : 'area'}.` : ''}</p>
				{#if drawing}<button class="fbtn" onclick={oncancel}>Cancel drawing</button>
				{:else}<DrawnAreas {ondraw} onchange={ondrawn} {onrename} />{/if}
			{:else if f.geo !== 'citywide'}
				<!-- #107: one field to type and pick (was #66's search box over a select) -->
				<AreaCombo geo={f.geo} areas={identifiers} value={f.identifier} label={pickPrompt(f.geo)}
					placeholder={f.geo === 'intersection' ? 'e.g. Bruckner, Queens Blvd, or pick' : 'Type a name or number, or pick'}
					onpick={(id) => onarea(f.geo, id)} />
			{/if}
		</div>
	</details>

	<details class="acc" {@attach section(() => ij.on)}>
		<summary>Filter by Crash Type</summary>
		<div class="body cols">
			<ul class="list">
				{#each ['cyclist', 'motorist', 'pedestrian'] as t}
					<li><button class="fbtn" class:active={f.filterType.fatality[t]} aria-pressed={f.filterType.fatality[t]} onclick={() => toggleType('fatality', t)}>{t} fatality</button></li>
				{/each}
				<li><button class="fbtn" class:active={f.filterType.noInjuryFatality} aria-pressed={f.filterType.noInjuryFatality} onclick={toggleNone}>No Injury / Fatality</button></li>
			</ul>
			<ul class="list">
				{#each ['cyclist', 'motorist', 'pedestrian'] as t}
					<li><button class="fbtn" class:active={f.filterType.injury[t]} aria-pressed={f.filterType.injury[t]} onclick={() => toggleType('injury', t)}>{t} injury</button></li>
				{/each}
			</ul>
		</div>
		<!-- Injury disks demo (Noel, 2026-12-06): the same crashes as these buttons pick, drawn as one disk
		     per person hurt or killed instead of the crash dots. Lives here, with the buttons it follows. -->
		<div class="body ij-body">
			<button class="fbtn pk-switch ij-switch" class:active={ij.on} role="switch" aria-checked={ij.on} onclick={oninjuries}>
				<span class="knob" aria-hidden="true"></span>Show as disks
			</button>
			{#if ij.on}
				<p class="msg small pk-line" aria-live="polite">{ij.busy ? 'Loading crashes…' : ij.line}</p>
				<div class="pk-legend" aria-label="Disk legend">
					<span>One disk per person, piled where the crash was, in place of the crash dots:</span>
					<ul class="sm-groups">
						{#each IJ.TYPES as t}<li><i class="ijchip {t.mark}" style:background-color={IJ.INJ_COLOR} style:color={IJ.EDGE} aria-hidden="true"></i>{t.label} injured</li>{/each}
						{#each IJ.TYPES as t}<li><i class="ijchip {t.mark}" style:background-color={IJ.KILLED_COLOR} style:color="#fff" aria-hidden="true"></i>{t.label} killed</li>{/each}
					</ul>
				</div>
				<p class="msg small">The buttons above pick the people (Unknown counts when all three types of a harm are on), with the same dates, area and vehicles as the dots.</p>
				<p class="msg small">{IJ.POINT_NOTE}</p>
				<p class="msg small">Source: NYPD, <a href={IJ.SOURCE.url}>{IJ.SOURCE.name}</a> ({IJ.SOURCE.id}), via NYC Open Data. Modified by BetaNYC: people counted per crash point.</p>
			{/if}
		</div>
	</details>

	<details class="acc" {@attach section()}>
		<summary>Filter by Vehicle Type Involved</summary>
		<div class="body cols">
			{#each VEHICLES as col}
				<ul class="list">
					{#each col as [k, label]}
						<li><button class="fbtn" class:active={f.filterVehicle[k]} aria-pressed={f.filterVehicle[k]} onclick={() => { f.filterVehicle[k] = !f.filterVehicle[k]; onchange(); }}>{label}</button></li>
					{/each}
				</ul>
			{/each}
		</div>
	</details>

	<!-- #119: the picked board's top 50 (#83), on its own switch, off at first; the switch is always in
	     sight, so people can find the lists (#93) -->
	<details class="acc" {@attach section(() => top)}>
		<summary>Top Intersections</summary>
		<div class="body">
			<button class="fbtn pk-switch" class:active={top} role="switch" aria-checked={top} onclick={ontop}>
				<span class="knob" aria-hidden="true"></span>Top intersections
			</button>
			{#if top && board}
				<BoardIx cd={board} label={areaLabel('community_board', { identifier: board })} {onfly} />
			{:else if top}
				<p class="msg small pk-line" aria-live="polite">Pick a community board under Filter by Boundary to see its top 50 intersections, numbered on the map.</p>
			{/if}
		</div>
	</details>

	<!-- #36: one switch; the reports follow the dates and area above. -->
	<details class="acc" {@attach section(() => pk.on)}>
		<summary>Illegal Parking (311)</summary>
		<div class="body">
			<button class="fbtn pk-switch" class:active={pk.on} role="switch" aria-checked={pk.on} onclick={onparking}>
				<span class="knob" aria-hidden="true"></span>Illegal parking (311)
			</button>
			{#if pk.on}
				<p class="msg small pk-line" aria-live="polite">{pk.busy ? 'Loading illegal parking reports…' : pk.line}</p>
				<div class="pk-legend" aria-label="Legend">
					<span><i class="pkchip" aria-hidden="true"></i><i class="pkchip up" aria-hidden="true"></i>One report each, piled up at its spot</span>
					<span><i class="ring" aria-hidden="true"></i>Reports nearby, added up</span>
				</div>
				{#if pk.meta}
					<details class="types">
						<summary>Types of complaint ({pk.meta.descriptors.length - pk.off.length} of {pk.meta.descriptors.length} on)</summary>
						<div class="type-btns">
							<button class="fbtn" onclick={() => onparkingtype('all')}>All on</button>
							<button class="fbtn" onclick={() => onparkingtype('none')}>All off</button>
						</div>
						<ul class="type-list">
							{#each pk.meta.descriptors as d}
								<li><label><input type="checkbox" checked={!pk.off.includes(d.descriptor)} onchange={() => onparkingtype(d.descriptor)} /> {d.descriptor}</label></li>
							{/each}
						</ul>
					</details>
					<p class="msg small">A 311 complaint is a report, not a proven violation. Source: <a href="https://data.cityofnewyork.us/d/erm2-nwe9">311 Service Requests</a> (erm2-nwe9), NYC 311 via NYC Open Data. Modified by BetaNYC through <a href="https://www.beta.nyc/boardstat/">BoardStat</a>: Illegal Parking only, January 2020 through {pk.meta.through}, placed in the map's areas.</p>
				{/if}
			{/if}
		</div>
	</details>

	<!-- #84: NYPD traffic summonses, every vehicle type; can be on with parking (side by side). -->
	<details class="acc" {@attach section(() => sm.on)}>
		<summary>Traffic Summonses (NYPD)</summary>
		<div class="body">
			<button class="fbtn pk-switch sm-switch" class:active={sm.on} role="switch" aria-checked={sm.on} onclick={onsummons}>
				<span class="knob" aria-hidden="true"></span>Traffic summonses (NYPD)
			</button>
			{#if sm.on}
				<p class="msg small pk-line" aria-live="polite">{sm.busy ? 'Loading traffic summonses…' : sm.line}</p>
				<div class="pk-legend" aria-label="Legend">
					<span><i class="smchip" aria-hidden="true"></i><i class="smchip up" aria-hidden="true"></i>One summons each, piled up at its point, colored by vehicle type:</span>
					<ul class="sm-groups">
						{#each SM.GROUPS as g}<li><i class="smchip" style:background={g.color} aria-hidden="true"></i>{g.label}</li>{/each}
					</ul>
					<span><i class="ring sm" aria-hidden="true"></i>Summonses nearby, added up</span>
				</div>
				{#if sm.meta}
					<details class="types">
						<summary>Vehicle types ({sm.meta.categories.length - sm.off.length} of {sm.meta.categories.length} on)</summary>
						<div class="type-btns">
							<button class="fbtn" onclick={() => onsummonstype('all')}>All on</button>
							<button class="fbtn" onclick={() => onsummonstype('none')}>All off</button>
							<button class="fbtn" onclick={() => onsummonstype({ only: SM.BIKE_TYPES })}>Bike types only</button>
						</div>
						<ul class="type-list">
							{#each sm.meta.categories as c}
								<li><label><input type="checkbox" checked={!sm.off.includes(c.category)} onchange={() => onsummonstype(c.category)} /> <i class="smchip" style:background={SM.groupColor(SM.groupOf(c.category))} aria-hidden="true"></i>{SM.categoryLabel(c.category)} <span class="n">{fmt(c.summonses)}</span></label></li>
							{/each}
						</ul>
						<p class="msg small">Bikes, e-bikes, e-scooters and mopeds have their own map: <a href={SM.BIKESTAT_URL}>BikeStat</a>.</p>
					</details>
					<!-- #120: station houses come and go with the summonses; on their own they made no sense to a tester -->
					<p class="msg small">{sh.line || `Blue shields: ${ST.LAYER_LABEL}. ${ST.LAYER_SCOPE}`} Some summons piles sit on a station house's block, so they may show where summonses were written up; the data does not say which.
						Source: <a href="https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page">NYPD's precincts page</a> (78 houses, read 2026-12-04). Placed on the map by BetaNYC with NYC Planning's address file (PAD 26d).</p>
					<p class="msg small">{SM.POINT_NOTE} {SM.RECORD_NOTE} NYC Traffic Rules are "NYC" through 2024 and "NYCTRR" from 2024; shown as one law.</p>
					<p class="msg small">Source: NYPD, {#each sm.meta.sources as src, i}{i ? ' and ' : ''}<a href={src.url}>{src.name}</a> ({src.id}){/each}, via NYC Open Data, {monthName(sm.meta.first_month)} through {monthName(sm.meta.last_month)}. Modified by BetaNYC: counted per point, vehicle type and code, no license plates, points joined within about 3 meters, placed in the map's areas.</p>
				{/if}
			{/if}
		</div>
	</details>

	<details class="acc">
		<summary>Data</summary>
		<div class="body">
			<button class="fbtn" onclick={ondownload}>Download Data (CSV)</button>
			<p class="msg small">Data through {maxDate}. Source: <a href="https://data.cityofnewyork.us/d/h9gi-nx95">NYC Open Data, Motor Vehicle Collisions – Crashes</a> (NYPD).</p>
		</div>
	</details>
</div>

<style>
	/* Desktop sizes follow the original scss (25px buttons, 1.2-1.4rem text). Phones get 44px targets. */
	.result { margin: 8px 10px 0 0; background: #4a4a4a; border-radius: 6px; padding: 8px 10px; }
	.addr { font-weight: 700; font-size: 14px; }
	.meta { font-size: 12px; opacity: .85; margin: 2px 0 8px; }
	.chips { display: flex; flex-wrap: wrap; gap: 6px; }
	.chip { min-height: 32px; padding: 3px 10px; border-radius: 16px; border: 0; background: var(--off-white); color: var(--marine);
		font: 500 12.5px var(--roboto); text-align: left; line-height: 1.2; cursor: pointer; }
	.chip small { display: block; font-size: 10.5px; color: #556; font-weight: 400; }
	details.acc { border-bottom: 1px solid var(--off-white); margin-right: 10px; }
	summary { list-style: none; min-height: 34px; display: flex; align-items: center; justify-content: space-between; cursor: pointer;
		text-transform: uppercase; font-weight: 500; font-size: 14px; gap: 8px; padding-top: 4px; }
	summary::-webkit-details-marker { display: none; }
	summary::after { content: '+'; font-size: 18px; width: 20px; text-align: center; }
	details[open] summary::after { content: '–'; }
	.body { padding: 4px 0 12px 10px; }
	.msg { font-size: 12px; font-weight: 500; line-height: 1.4; margin: 0 0 10px; }
	.msg.small { font-weight: 400; margin-top: 8px; opacity: .9; }
	.msg a { color: var(--yellow-orange); }
	.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
	/* every boundary button the same width, Draw again and Cancel too (Noel's review, 2026-11-19) */
	.list.one .fbtn { width: 190px; }
	.cols .fbtn { letter-spacing: 0; padding: 0 8px; }
	.cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
	.cols .fbtn { width: 100%; } /* every crash type and vehicle button the same width (#42) */
	.fbtn { height: 25px; line-height: 25px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine-light);
		font: 500 12px var(--roboto); letter-spacing: .5px; text-transform: capitalize; text-align: left; padding: 0 10px; cursor: pointer;
		white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
	.fbtn:hover { background: var(--btn-hover); color: var(--marine); }
	.fbtn.active { background: var(--yellow-orange); color: var(--marine); }
	.fbtn:disabled { opacity: .45; cursor: not-allowed; background: var(--off-white); color: var(--marine-light); }
	.dates { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px 10px; }
	label { display: block; font-size: 12px; font-weight: 500; }
	select { display: block; width: 100%; height: 25px; margin-top: 4px; border: 0; border-radius: 4px; background: var(--off-white);
		color: var(--marine-light); font: 500 12px var(--roboto); padding: 0 6px; min-width: 0; max-width: 100%; }
	.ix-note { margin: 10px 10px 8px 0; }
	.linkish { border: 0; background: none; padding: 0; font: inherit; color: var(--yellow-orange); text-decoration: underline; cursor: pointer; }
	.msg.custom { margin: 12px 10px 8px 0; color: var(--yellow-orange); }

	/* #36 illegal parking switch, legend and types */
	.pk-switch { display: flex; align-items: center; gap: 8px; width: 210px; /* the longest, "Traffic summonses (NYPD)", whole */ text-transform: none; }
	.knob { width: 22px; height: 12px; border-radius: 6px; background: #b9b9b9; position: relative; flex: 0 0 22px; }
	.knob::after { content: ''; position: absolute; top: 1px; left: 1px; width: 10px; height: 10px; border-radius: 50%; background: #fff; }
	.pk-switch.active .knob { background: #2359a8; }
	.pk-switch.active .knob::after { left: 11px; }
	.pk-line { margin: 8px 10px 6px 0; }
	.pk-legend { display: flex; flex-direction: column; gap: 4px; font-size: 12px; margin: 0 10px 8px 0; }
	.pk-legend span { display: flex; align-items: center; gap: 6px; }
	.pk-legend i { display: inline-block; flex: 0 0 auto; }
	.pk-legend .pkchip { width: 7px; height: 7px; border-radius: 50%; background: #2359a8; box-shadow: 0 0 0 .75px #fff; }
	.pk-legend .pkchip.up { margin-left: -6px; transform: translateY(-3px); }
	.smchip { display: inline-block; flex: 0 0 auto; width: 8px; height: 8px; background: #2fb3a2; box-shadow: 0 0 0 1px #1b1b1b; }
	.sm-groups { list-style: none; margin: 0 0 0 4px; padding: 0; display: flex; flex-direction: column; gap: 3px; font-size: 12px; }
	.sm-groups li { display: flex; align-items: center; gap: 6px; }
	.pk-legend .smchip.up { margin-left: -6px; transform: translateY(-3px); }
	.pk-legend .ring.sm { background: rgba(16, 91, 99, .45); border-color: #062c30; }
	.sm-switch.active .knob { background: #105b63 !important; }
	.ij-switch.active .knob { background: #a63603 !important; }
	.ij-body { padding-top: 0; }
	/* the disks' marks, as on the map (piles.js onMark); `color` is the mark's ink */
	.ijchip { display: inline-block; flex: 0 0 auto; width: 13px; height: 13px; margin: 1px; border-radius: 50%; box-shadow: 0 0 0 1px #1b1b1b; }
	.ijchip.dot { background-image: radial-gradient(circle, currentColor 2.5px, transparent 3px); }
	.ijchip.stripe { background-image: linear-gradient(90deg, transparent 5px, currentColor 5px 8px, transparent 8px); }
	.ijchip.cross { background-image: linear-gradient(currentColor, currentColor), linear-gradient(currentColor, currentColor);
		background-size: 9px 2px, 2px 9px; background-position: center; background-repeat: no-repeat; }
	.type-list .n { color: #555; font-size: 11px; }
	.pk-legend .ring { width: 14px; height: 14px; border-radius: 50%; background: rgba(35, 89, 168, .45); border: 1px solid #163a70; background-clip: padding-box; box-shadow: 0 0 0 1px #fff; }
	details.types { margin: 0 10px 6px 0; }
	details.types summary { text-transform: none; font-size: 12px; min-height: 28px; }
	/* its own +/– (the outer section's open state must not flip it) */
	details.types:not([open]) > summary::after { content: '+'; }
	details.types[open] > summary::after { content: '–'; }
	.type-btns { display: flex; gap: 8px; margin: 4px 0 6px; }
	.type-btns .fbtn { width: auto; }
	.type-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
	.type-list label { display: flex; align-items: center; gap: 6px; font-weight: 400; cursor: pointer; }
	.type-list input { margin: 0; accent-color: #2359a8; }

	/* phone: bigger touch targets */
	:global(.phone) .fbtn, :global(.phone) select { height: 44px; line-height: 44px; font-size: 14px; }
	:global(.phone) .fbtn { width: 100%; }
	:global(.phone) .list.one { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
	:global(.phone) .list.one .fbtn { width: 100%; }
	:global(.phone) summary { min-height: 48px; font-size: 14px; }
	:global(.phone) details.acc { margin-right: 0; }
	:global(.phone) .body { padding-left: 0; }
	:global(.phone) .chip { min-height: 44px; }
	:global(.phone) .pk-switch { width: 100%; }
	:global(.phone) .type-list label { min-height: 36px; font-size: 14px; }
	:global(.phone) .type-list input { width: 20px; height: 20px; }
	:global(.phone) .result { margin-right: 0; }
</style>
