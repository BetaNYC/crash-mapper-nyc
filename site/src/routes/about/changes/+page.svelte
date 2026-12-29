<script>
	// What BetaNYC did to each dataset, in one place (#154). The short "Modified by BetaNYC" lines beside each layer on
	// the map stay there. When a pipeline script changes what it does to the data, change its part here too.
	import AboutShell, { up } from '#lib/ui/AboutShell.svelte';
	import { ixWords } from '#lib/ixlist.js';
	import { ABOUT } from '#lib/state/place.js';

	let { data } = $props();
	const w = $derived(ixWords(data.meta?.intersections)), b = $derived(data.meta?.boundaries);
	const release = $derived(b?.release?.toUpperCase());
	const LAYER_NAME = { city_council: 'City Council districts', community_board: 'Community districts',
		neighborhood: 'Neighborhood Tabulation Areas (2020)', nypd_precinct: 'Police precincts',
		senate: 'State Senate districts', assembly: 'State Assembly districts' };
	const PLANNING = 'https://www.nyc.gov/content/planning/pages/resources/datasets';

	const TOC = [['crashes', 'Crashes'], ['intersections', 'Intersection lists'], ['districts', 'District lines'], ['addresses', 'Addresses'],
		['parking', 'Illegal parking (311)'], ['summonses', 'Traffic summonses'], ['codes', 'Words for the violation codes'], ['stations', 'NYPD station houses']];
</script>

{#snippet crashes()}NYPD, <a href="https://data.cityofnewyork.us/d/h9gi-nx95">Motor Vehicle Collisions – Crashes</a> (h9gi-nx95), on NYC Open Data{/snippet}

<AboutShell title="What BetaNYC changed" meta={data.meta} under toc={TOC}>
	<p>BetaNYC modified the data to put it on this map. This page says how, dataset by dataset. The publisher's own dataset is
		always the official record.</p>

	<section aria-labelledby="crashes">
		<h2 id="crashes">Crashes</h2>
		<p class="source"><strong>Source:</strong> {@render crashes()}.</p>
		<ul>
			<li>Crashes from July 2012 to October 2023 come from a copy BetaNYC saved on November 19, 2026. Newer ones are read again
				every night, so what NYPD corrects there shows up here.</li>
			<li>A crash dated in the future is left out.</li>
			<li>Each crash is placed in today's district lines, whatever its year, and in one district of each kind. A crash on the water
				or a bridge can be in none.</li>
			<li>A point outside a box drawn around the city is not used. That crash still counts in the citywide numbers.</li>
			<li>The vehicle types NYPD writes are sorted into eight, with the original Crash Mapper's table.</li>
			<li>If NYPD gives no total of people injured or killed, it is pedestrians, cyclists and motorists added up. “Unknown” is the
				total less those three.</li>
			<li>“Show as disks” counts the people at each crash point.</li>
		</ul>
		{@render up()}
	</section>

	<section aria-labelledby="intersections">
		<h2 id="intersections">Intersection lists</h2>
		<p class="source"><strong>Sources:</strong> crashes: {@render crashes()}. Street corners: NYC Department of City Planning,
			<a href="{PLANNING}/lion">LION single-line street base map</a>{#if w}, release {w.release}{/if}.</p>
		<p>BetaNYC built the lists from these; they are not official City lists. NYC Planning makes no claim about LION's accuracy.</p>
		<p><strong>The 500.</strong> BetaNYC picks them in four steps:</p>
		<ol>
			<li>Draw a circle with a 90-foot radius around every street corner in LION{#if w}: {w.corners} corners where two or more streets
				meet{/if}. Highways, ramps and paths are left out.</li>
			<li>Count corners less than 50 feet apart, often one crossing drawn twice, as one place.</li>
			<li>For each place, count the crashes that injured or killed at least one person in 24 months
				(<a href="{ABOUT}#all-lists" data-sveltekit-reload>which months, and when the lists are rebuilt</a>).</li>
			<li>Keep the 500 with the most. On a tie, the place with more people injured or killed comes first.</li>
		</ol>
		<p>The method is the original Crash Mapper's. GreenInfo Network built it for CHEKPEDS, and planned to refresh the list by hand every
			year or two. BetaNYC added two things: joining the corners that are close together, and the rule for a tie.</p>
		<p><strong>The top 50 in each community board, and the top 20 in every other area.</strong> The same places, counted the same way
			over the same months, with the people injured and killed (pedestrians, cyclists, motorists).</p>
		<ul>
			<li>The large parks and airports that belong to no board get their own lists.</li>
			<li>NYC Planning's street map has few corners inside some of them. Many of their crashes are on highways and parkways, which have
				no corners on the map. Each of those lists says how many crashes it cannot count.</li>
			<li>Crashes without a location are in no list.</li>
		</ul>
		{@render up()}
	</section>

	<section aria-labelledby="districts">
		<h2 id="districts">District lines</h2>
		<p class="source"><strong>Source:</strong> {b?.publisher ?? "NYC Department of City Planning, Bytes of the Big Apple"}{#if release}, release
			{release}{/if}, shoreline-clipped.</p>
		<ul>
			<li>Each file was turned into the map's projection, and each district was given its number or name as the identifier. The lines
				are not otherwise changed. Neighborhoods show NYC Planning's own borough name.</li>
			<li>The original Crash Mapper used older lines, so district numbers can differ from crashmapper.org.</li>
			<li>The five borough outlines are the exception: they are the original Crash Mapper's own copy.</li>
		</ul>
		{#if b?.layers}
			<ul>
				{#each Object.entries(b.layers) as [k, l] (k)}
					<li>{LAYER_NAME[k] ?? k}: <a href={l.page} aria-label="{LAYER_NAME[k] ?? k}, dataset page">dataset page</a>, <a href={l.url} aria-label="{LAYER_NAME[k] ?? k}, file">file</a>{#if l.open_data}, also on <a href="https://data.cityofnewyork.us/d/{l.open_data}" aria-label="{LAYER_NAME[k] ?? k} on NYC Open Data">NYC Open Data</a>{/if}</li>
				{/each}
			</ul>
		{/if}
		{@render up()}
	</section>

	<section aria-labelledby="addresses">
		<h2 id="addresses">Addresses</h2>
		<p class="source"><strong>Source:</strong> NYC Department of City Planning's <a href={PLANNING}>address file</a> (PAD){#if release}, release
			{release}{/if}, as NYC Planning Labs prepares it for <a href="https://geosearch.planninglabs.nyc/">GeoSearch</a>.</p>
		<ul>
			<li>BetaNYC keeps each address, its ZIP code and its point, and leaves out the rest.</li>
			<li>Street names are matched on one short spelling, so “Street” and “St” find the same place.</li>
			<li>The borough, community board and City Council district of each address come from the same lines as the crashes.</li>
			<li>New on December 29, 2026: the map's link keeps the address you pick. Opening the link looks it up in this file again, so an
				address that is not in the file shows nothing.</li>
		</ul>
		{@render up()}
	</section>

	<section aria-labelledby="parking">
		<h2 id="parking">Illegal parking (311)</h2>
		<p class="source"><strong>Source:</strong> NYC 311, <a href="https://data.cityofnewyork.us/d/erm2-nwe9">311 Service Requests from 2020 to Present</a> (erm2-nwe9),
			on NYC Open Data, through BetaNYC's <a href="https://www.beta.nyc/boardstat/">BoardStat</a>.</p>
		<ul>
			<li>Only the Illegal Parking complaints that have a location are kept, from January 2020 to the newest crash date. Data before 2020 is not included.</li>
			<li>Each spot is rounded to about 1 meter. Complaints of one type at one spot are added up for each month.</li>
			<li>Each spot is placed in the same areas as the crashes.</li>
		</ul>
		{@render up()}
	</section>

	<section aria-labelledby="summonses">
		<h2 id="summonses">Traffic summonses</h2>
		<p class="source"><strong>Source:</strong> NYPD, Moving Violation B Summons, <a href="https://data.cityofnewyork.us/d/57p3-pdcj">Year to Date</a> (57p3-pdcj)
			and <a href="https://data.cityofnewyork.us/d/bme5-7ty4">Historic</a> (bme5-7ty4), on NYC Open Data, from January 2018, updated by NYPD each quarter.</p>
		<ul>
			<li>NYC Open Data counts the summonses per point, vehicle type, law and code for each month. No single summons and no license plate is downloaded.</li>
			<li>A month in both datasets comes from Year to Date, unless Year to Date has only a few late rows for it. When Year to Date
				starts over in January, BetaNYC keeps its last copy of the old year until Historic has it.</li>
			<li>Dates before January 2018 or in the future are left out.</li>
			<li>Points outside the city are left off and counted.</li>
			<li>Each point is rounded to about 1 meter, points within about 3 meters are joined, and each is placed in the same areas as the crashes.</li>
			<li>NYC Traffic Rules are written “NYC” through 2024 and “NYCTRR” from 2024 on; the map shows them as one law.</li>
		</ul>
		{@render up()}
	</section>

	<section aria-labelledby="codes">
		<h2 id="codes">Words for the violation codes</h2>
		<p class="source"><strong>Source:</strong> NYS Department of Motor Vehicles, <a href="https://data.ny.gov/d/q4hy-kbtf">Traffic Tickets Issued: Four Year Window</a>
			(q4hy-kbtf), on data.ny.gov, and the codes on NYPD's summonses, above.</p>
		<ul>
			<li>BetaNYC joined the two lists, only where the code is exactly the same.</li>
			<li>A code gets no words if DMV gives it two meanings, or if NYPD uses it under two laws.</li>
			<li>The words were taken out of capitals, not rewritten. They stay when DMV's four years no longer list the code.</li>
		</ul>
		{@render up()}
	</section>

	<section aria-labelledby="stations">
		<h2 id="stations">NYPD station houses</h2>
		<p class="source"><strong>Source:</strong> <a href="https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page">NYPD's precincts page</a> on
			nyc.gov, read December 4, 2026 for BetaNYC's BikeStat.</p>
		<ul>
			<li>BetaNYC placed each address with NYC Planning's address file (PAD){#if release}, and checked it against release {release}{/if}.</li>
		</ul>
		{@render up()}
	</section>
</AboutShell>
