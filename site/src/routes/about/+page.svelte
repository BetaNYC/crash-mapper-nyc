<script>
	// About, its own page (#154; a pop-up until then): BetaNYC's note, CHEKPEDS's text word for word (nyc-crash-mapper
	// AboutCopy.js; new wording waits for #128), and one glossary of the words on the map.
	// Help (Modal.svelte) has the videos and the how-to steps; what was done to the data is on changes/.
	import { ABOUT } from '#lib/state/place.js';
	import AboutShell from '#lib/ui/AboutShell.svelte';
	import { ixWords, monthYear } from '#lib/ixlist.js';
	import { codeList, POINT_NOTE } from '#lib/summons.js';
	import CODES from '#lib/violation-codes.json';

	let { data } = $props();
	const w = $derived(ixWords(data.meta?.intersections));
	const changes = `${ABOUT}changes/`;
	let find = $state(''); // the code list (#122)

	const TOC = [
		['prototype', 'About this prototype'],
		['chekpeds', "CHEKPEDS's text"], ['take-action', 'Take action', 1], ['get-more-information', 'Get more information', 1],
		['about-crash-mapper', 'About Crash Mapper', 1], ['disclaimer', 'Disclaimer', 1], ['copyright', 'Copyright', 1],
		['glossary', 'Glossary'], ['g-crashes', 'Crashes', 1], ['g-areas', 'Areas', 1], ['g-intersections', 'Intersections', 1],
		['g-parking', 'Illegal parking (311)', 1], ['g-summonses', 'Traffic summonses (NYPD)', 1],
		['changes', 'What BetaNYC changed']
	];
</script>

<AboutShell title="About NYC Crash Mapper" toc={TOC}>
	<section aria-labelledby="prototype">
		<h2 id="prototype">About this prototype</h2>
		<p>This is an open source rebuild of NYC Crash Mapper by BetaNYC, made to keep CHEKPEDS's tool running without CARTO.
			It reads NYC Open Data (<a href="https://data.cityofnewyork.us/d/h9gi-nx95">Motor Vehicle Collisions – Crashes</a>, NYPD)
			every night{#if data.meta?.min_month}{' '}and currently holds crashes from {monthYear(data.meta.min_month)} on{/if}.</p>
		<p>Three layers can go on the map next to the crashes, never blended with them into a score: illegal parking reports to 311,
			traffic summonses (NYPD) and NYPD station houses. The map shows no link between them and the crashes; it only puts them side by side.</p>
	</section>

	<!-- CHEKPEDS's own words. Do not edit them: tests/about.test.mjs compares every one. -->
	<section aria-labelledby="chekpeds">
		<h2 id="chekpeds">CHEKPEDS's text</h2>
		<p class="by">Everything in this part is CHEKPEDS's text from crashmapper.org.</p>
<h3 id="take-action">TAKE ACTION</h3>
		<ul>
			<li><p>Start a <a href="https://campaigns.transalt.org/new"><strong>PETITION</strong></a> to raise the profile of your traffic problems</p></li>
			<li><p>Start a <a href="https://www.transalt.org/organize"><strong>CAMPAIGN</strong></a> to obtain the installation of traffic safety features in your area</p></li>
			<li><p>Get traffic safety <a href="http://visionheroinc.org"><strong>EDUCATION</strong></a> for your school</p></li>
			<li><p><a href="https://www.transalt.org/familiesforsafestreets"><strong>JOIN</strong></a> families of other victims to seek traffic justice</p></li>
			<li><p>Report a crash to the <a href="mailto:tips@streetsblog.org"><strong>PRESS</strong></a>.</p></li>
		</ul>
		<h3 id="get-more-information">GET MORE INFORMATION</h3>
		<ul>
			<li><p><a href="http://www.nycvzv.info"><strong>TRAFFIC CALMING</strong></a> features installed in your neighborhood</p></li>
			<li><p>Vision Zero (zero traffic deaths) Pedestrian Safety Action <a href="http://www.nyc.gov/html/dot/html/pedestrians/ped-safety-action-plan.shtml"><strong>PLANS</strong></a></p></li>
			<li><p>Vision Zero <a href="http://www1.nyc.gov/site/visionzero/initiatives/initiatives.page"><strong>REPORT CARDS</strong></a></p></li>
			<li><p><a href="http://www.nyc.gov/html/dot/html/contact/contact-form.shtml"><strong>CONTACT</strong></a> the Department of Transportation</p></li>
			<li><p>Get <a href="mailto:excom@chekpeds.com?subject=NYC%20Crash%20Mapper"><strong>ANSWERS</strong></a> to any question on NYC Crash Mapper</p></li>
		</ul>
		<h3 id="about-crash-mapper">ABOUT CRASH MAPPER</h3>
		<p><strong>MAPPING WITH CUSTOMIZED FILTERING</strong>: The map allows a user to create a customized filter of any area and track it over time. This is particularly helpful to see the impact of Vision Zero improvements on a corridor, a slow zone, a school zone, etc. This is in addition to other more traditional filters like Borough, Community Boards, NYPD Precincts and more. Any active filters may easily be shared with others using the website's URL.</p>
		<p><strong>ANALYZING:</strong> TREND allows you to compare two selected areas’ performance against each other and to a citywide or borough-wide reference, while filtering by date range or type of crash. COMPARE lets you compare two time periods for a given area. RANK shows where one area or intersection ranks in terms of safety in the context of all similar areas over the most recent two-year period.</p>
		<p><strong>ENHANCED DATA</strong>: Collision data is updated from the NYC Open Data Portal daily or as soon as new data becomes available, with a sweep back one month to catch recently updated data. NYC Crash Mapper uses vehicle collision data for New York City from August 2011 to the present. The data was aggregated and normalized from the NYC Open Data Portal <a href="https://data.cityofnewyork.us/Public-Safety/NYPD-Motor-Vehicle-Collisions/h9gi-nx95"><strong>NYPD Motor Vehicle Collisions</strong></a> and <a href="https://github.com/talos/nypd-crash-data-bandaid"><strong>John Krauss's NYPD Crash Data Bandaid</strong></a>.</p>
		<p>As a result of some of the source data not being geocoded, the statistics (total crashes, fatalities, and injuries) displayed in the bottom of the map view may differ from what is shown on the map when Filter By Boundary is set to "Citywide." When a Filter By Boundary other than "Citywide" is used, such as a "Community Board", the stats will only display counts for crashes that have been geocoded and are located within a selected boundary.</p>
		<p>In the NYPD motor vehicles collisions dataset, some injuries and fatalities do not have a role/vehicle ascribed to them. “Other” includes crashes in the source data that are not labeled by category (pedestrian, cyclists or motorists). In our experience they include mostly crashes where the victims are e-bike users.</p>
		<p>NYPD captures up to five (5) vehicles included in a crash. As long as any one of these vehicles matches the filter selected, the related injuries and fatalities will be counted – even if the vehicle is potentially not directly responsible for the fatalities/injuries.</p>
		<p><strong>NYC CRASH MAPPER</strong> was made possible by <a href="https://carto.com/"><strong>CARTO</strong></a> for hosting the data and making the creation of this tool possible through their Grants For Good program; by The Lily Auchincloss and PEPSI foundations, the Manhattan Borough President and the New York City Council. The <a href="https://lilynyc.org/"><strong>LILY AUCHINCLOSS FOUNDATION</strong></a> generous grant helped to write the vehicular analysis modules.</p>
		<p>This application is the result of four iterations of a mapping initiative started by Transportation Alternatives in 2006 and continued by John Kraus.The current version of the application with charts was built in 2017 by Chris Henrick and <a href="https://greeninfo.org"><strong>GreenInfo Network</strong></a>.</p>
		<p><a href="http://chekpeds.com/"><strong>CHECKPEDS</strong> </a>is a 501(c)(3) non-profit organization founded in 2005 that advocates for pedestrian safety, primarily focusing on the west side of Manhattan. Data has played a critical role in the coalition's success in highlighting the concentration of fatalities and injuries to the authorities. This resulted in the DOT installing traffic calming features in the area, including bike lanes, protected pedestrian crossings and traffic calming measures. It is CHEKPEDS’ hope that this easy-to-use tool will empower many other activists and individuals in New York City to gain an understanding of how dangerous their streets are and obtain the installation of safety features.</p>
		<p>You may <a href="mailto:excom@chekpeds.com?subject=NYC%20Crash%20Mapper"><strong>email CHEKPEDS</strong></a> regarding any questions or concerns about NYC Crash Mapper.</p>
		<h3 id="disclaimer">Disclaimer</h3>
		<p>Crash Mapper has no legal bearing and is intended for informational purposes only.</p>
		<h3 id="copyright">Copyright</h3>
		<p>NYC Crash Mapper &copy; CHECKPEDS {new Date().getFullYear()}</p>
	</section>

	<!-- Not CHEKPEDS's copy. One place for each word, and only what the site said before (#65, #83, #84, #99, #122-#124). -->
	<section aria-labelledby="glossary">
		<h2 id="glossary">Glossary</h2>
		<p>The words on the map and the charts, by BetaNYC.</p>

		<h3 id="g-crashes">Crashes</h3>
		<dl>
			<dt>No Injury / Fatality</dt>
			<dd>The button for crashes where nobody was counted as injured or killed.</dd>
			<dt>Unknown</dt>
			<dd>People NYPD did not list as a pedestrian, cyclist or motorist. They are in the totals. CHEKPEDS's text calls them
				“Other” and <a href="#about-crash-mapper">says more</a>.</dd>
			<dt>Other / Unspecified</dt>
			<dd>A vehicle that is none of the other seven types, or a crash with no vehicle type.</dd>
			<dt>Where a crash is</dt>
			<dd>The spot where NYPD placed the crash.</dd>
		</dl>

		<h3 id="g-areas">Areas</h3>
		<dl>
			<dt>Community board</dt>
			<dd>The City has 59 community boards. Rank shows 71: the other 12 are large parks and airports that belong to no board (NYC
				Planning's Joint Interest Areas, such as Central Park or LaGuardia Airport).</dd>
			<dt>Neighborhood (NTA)</dt>
			<dd>One of NYC Planning's 2020 Neighborhood Tabulation Areas.</dd>
			<dt>Custom: an area you draw</dt>
			<dd>Your own shape on the map. You can have two. The map shows the crashes inside both, added together; a crash inside both
				areas counts once there.</dd>
		</dl>

		<h3 id="g-intersections">Intersections</h3>
		<dl>
			<dt id="the-500">The 500 intersections</dt>
			<dd>The 500 intersections with the most crashes that injured or killed someone{#if w}, {w.start} to {w.end}{/if}. Their
				numbers on the map and charts are for the dates you choose, so an intersection can show fewer crashes for other dates. A
				crash within 90 feet of two intersections on the list counts for both.
				{#if w}The list was built {w.built} and is rebuilt every year, next around {w.next}. Between rebuilds the same 500 stay
					on the map, and their crash numbers update every night.{/if}</dd>
			<dt id="top-50">Top 50</dt>
			<dd>The 50 intersections in one community board with the most crashes that injured or killed someone, over the same 24 months
				as the 500. Parks and airports have their own lists, which can be short. An intersection on the line between two boards is
				in both lists.</dd>
			<dt id="top-20">Top 20</dt>
			<dd>On the Rank page: the 20 worst intersections in one borough, district, neighborhood, precinct, community board or area you
				draw, counted the same way over the same 24 months. A few small places, mostly parks and cemeteries, have fewer than 20.
				An intersection on the line between two areas is in both lists. It is in a drawn area's list when its center is inside your shape.</dd>
		</dl>
		<p><a href="{changes}#intersections">How BetaNYC picks them</a></p>

		<h3 id="g-parking">Illegal parking (311)</h3>
		<dl>
			<dt>311 complaint</dt>
			<dd>A report someone made to 311. It is not a proven violation, and it does not mean a ticket was written. Where people report
				more, more shows up: reporting differs from one neighborhood to the next.</dd>
		</dl>

		<h3 id="g-summonses">Traffic summonses (NYPD)</h3>
		<dl>
			<dt>Summons</dt>
			<dd>A moving-violation summons that NYPD wrote. It is an enforcement record, not a crash: it shows where officers wrote
				summonses, which depends on where they were sent.</dd>
			<dt>Where a summons is</dt>
			<dd>{POINT_NOTE}</dd>
			<dt>Station house</dt>
			<dd>A blue shield on the map: one of NYPD's 78 precinct station houses (the 77 numbered precincts and Central Park). Some summons
				piles sit on a station house's block, so they may show where summonses were written up; the data does not say which. The map shows no numbers about the houses.</dd>
			<dt>State law, City rule</dt>
			<dd>On the map's cards, “State law” is the NYS Vehicle and Traffic Law and “City rule” is the NYC Traffic Rules.</dd>
			<dt id="codes">Violation code</dt>
			<dd>The law or rule on a summons, as a code. NYPD publishes the codes without words; the words here are the NYS Department of
				Motor Vehicles' own, so some are short or clipped. “No words” means DMV's list does not have that code. This is not legal
				advice; the law itself is the official record.
				<label class="find">Find a code or word<input type="search" bind:value={find} placeholder="1110A or helmet" /></label>
				{#each codeList(CODES, find) as l (l.name)}
					<details open={!!find.trim()}><summary>{l.name} ({l.rows.length})</summary>
						<ul class="codes">{#each l.rows as [c, words] (c)}<li><b>{c}</b> <span>{words ?? 'No words'}</span></li>{/each}</ul>
					</details>
				{:else}<p role="status">No code or word matches.</p>{/each}
			</dd>
		</dl>
	</section>

	<section aria-labelledby="changes">
		<h2 id="changes">What BetaNYC changed</h2>
		<p>BetaNYC modified the data to put it on this map. <a href={changes}>What BetaNYC changed</a> says how, dataset by dataset,
			with every source.</p>
	</section>
</AboutShell>

<style>
	.by { font-style: italic; }
	.find { display: block; margin: 10px 0 6px; font: 500 14px var(--roboto); }
	.find input { display: block; width: 100%; max-width: 24rem; height: 44px; margin-top: 4px; padding: 0 10px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine); font: 16px var(--roboto); }
	.find input::placeholder { color: var(--hint); opacity: 1; }
	details { margin: 0; } summary { min-height: 44px; display: list-item; padding: 11px 0; cursor: pointer; }
	.codes { list-style: none; padding: 0; margin: 0 0 8px; font-size: 14px; }
	.codes li { display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 8px; margin: 0; padding: 4px 0; border-bottom: 1px solid var(--line); }
</style>
