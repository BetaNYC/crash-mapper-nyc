<script>
	// About, its own page (#154): who makes Crash Mapper, then two equal parts. "From CHEKPEDS" is CHEKPEDS's text
	// (its new wording of December 2026, #128, with BetaNYC's small corrections). "From BetaNYC" is BetaNYC's: it names BetaNYC and CHEKPEDS the
	// same way, and never says "we" or "our", since the page has two voices.
	// Help (Modal.svelte) has the videos and the how-to steps; what was done to the data is on changes/.
	import { ABOUT } from '#lib/state/place.js';
	import AboutShell, { up } from '#lib/ui/AboutShell.svelte';
	import { ixWords } from '#lib/ixlist.js';
	import { codeList, POINT_NOTE } from '#lib/summons.js';
	import CODES from '#lib/violation-codes.json';

	let { data } = $props();
	const w = $derived(ixWords(data.meta?.intersections));
	const changes = `${ABOUT}changes/`;
	let find = $state(''); // the code list (#122)

	const TOC = [
		['who', 'Who makes Crash Mapper'],
		['chekpeds', 'From CHEKPEDS', [['take-action', 'Take action'], ['get-more-information', 'Get more information'],
			['about-crash-mapper', 'About Crash Mapper'], ['disclaimer', 'Disclaimer'], ['copyright', 'Copyright']]],
		['betanyc', 'From BetaNYC', [
			['glossary', 'Glossary', [['g-crashes', 'Crashes'], ['g-areas', 'Areas'], ['g-intersections', 'Intersections'],
				['g-parking', 'Illegal parking (311)'], ['g-summonses', 'Traffic summonses (NYPD)']]],
			['changes', 'What BetaNYC changed'],
			['visits', 'How BetaNYC counts visits', [['outside-servers', 'Other servers']]],
			['ai', 'How BetaNYC used AI tools']]]
	];
</script>

<AboutShell title="About NYC Crash Mapper" meta={data.meta} toc={TOC}>
	<section aria-labelledby="who">
		<h2 id="who"><span id="prototype">Who makes Crash Mapper</span></h2>
		<p>NYC Crash Mapper is a partnership between CHEKPEDS and BetaNYC.</p>
		<ul class="who">
			<li><p><strong><a href="https://chekpeds.com">CHEKPEDS</a></strong> owns NYC Crash Mapper and created it.</p>
				<p>CHEKPEDS is a nonprofit, founded in 2005, that works for pedestrian safety in New York City.</p></li>
			<li><p><strong><a href="https://beta.nyc">BetaNYC</a></strong> builds and runs it with CHEKPEDS.</p>
				<p>In 2026, BetaNYC rebuilt the tool as version 2.0, with open source software. BetaNYC hosts and maintains it.</p></li>
		</ul>
		<p>Crash Mapper is open source. Every night it reads the crashes from NYC Open Data:
			<a href="https://data.cityofnewyork.us/d/h9gi-nx95">Motor Vehicle Collisions – Crashes</a>, from NYPD.</p>
		<p>BetaNYC added three layers that can go on the map next to the crashes:</p>
		<ul>
			<li>illegal parking reports to 311;</li>
			<li>traffic summonses (NYPD);</li>
			<li>NYPD station houses.</li>
		</ul>
		<p>They are never blended with the crashes into a score. The map shows no link between them and the crashes; it only puts them
			side by side.</p>
		{@render up()}
	</section>

	<!-- CHEKPEDS's text. Change it only with CHEKPEDS's or Noel's yes: tests/about.test.mjs compares every word. -->
	<section aria-labelledby="chekpeds">
		<h2 id="chekpeds">From CHEKPEDS</h2>
		<p class="by">This part is CHEKPEDS's text, updated in December 2026, with small corrections by BetaNYC.</p>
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
		{@render up()}
		<h3 id="about-crash-mapper">ABOUT CRASH MAPPER</h3>
		<p class="start">Crash Mapper visualizes traffic crashes and summonses to inform activists, press, agencies and elected officials in the fight to reach the goal of zero fatalities.</p>
		<p class="start"><strong>MAPPING WITH CUSTOMIZED FILTERING</strong>: The mapping feature tracks various data: fatalities and injuries by type of street user and by type of vehicle, traffic summonses, and illegal parking complaints.</p>
		<p>The map allows a user to create up to two customized filters of any area and track them over time. This is in addition to other more traditional filters like Borough, Community Boards, City Council districts, NYPD Precincts and more. Any active filters may easily be shared with others using the customized link.</p>
		<p class="start"><strong>ANALYZING:</strong> TREND allows you to compare two selected areas’ performance against each other and to a citywide or borough-wide reference, while filtering by date range or type of crash. COMPARE lets you compare two time periods for a given area, including two custom areas. RANK shows where one area or intersection ranks in terms of safety in the context of all similar areas over the most recent two-year period.</p>
		<p class="start"><strong>ENHANCED DATA</strong>: Collision data is updated from the NYC Open Data Portal daily or as soon as new data becomes available, with a sweep back to November 2023 to catch recently updated data. NYC Crash Mapper uses vehicle collision data for New York City from July 2012 to the present. The data is aggregated and normalized from the NYC Open Data Portal <a href="https://data.cityofnewyork.us/Public-Safety/NYPD-Motor-Vehicle-Collisions/h9gi-nx95"><strong>NYPD Motor Vehicle Collisions</strong></a>. Traffic summonses are from NYPD's Moving Violation B Summons data, <a href="https://data.cityofnewyork.us/d/57p3-pdcj"><strong>Year to Date</strong></a> and <a href="https://data.cityofnewyork.us/d/bme5-7ty4"><strong>Historic</strong></a>. Illegal parking complaints are from NYC 311's <a href="https://data.cityofnewyork.us/d/erm2-nwe9"><strong>311 Service Requests</strong></a>.</p>
		<p class="start"><strong>CAVEAT</strong>: As a result of some of the source data not being geocoded, the statistics (total crashes, fatalities, and injuries) displayed in the bottom of the map view may differ from what is shown on the map when the boundary is "Citywide." The stats filtered by boundary will only display counts for crashes that have been geocoded and are located within a selected boundary.</p>
		<p>“Other” includes crashes in the source data that are not labeled by category (pedestrian, cyclist or motorist). In our experience they include mostly crashes where the victims are e-bike users.</p>
		<p>NYPD captures up to five (5) vehicles included in a crash. As long as any one of these vehicles matches the filter selected, the related injuries and fatalities will be counted – even if the vehicle is potentially not directly responsible for the fatalities/injuries.</p>
		<p class="start"><strong>NYC CRASH MAPPER v 2.0</strong> is made possible by <a href="https://beta.nyc"><strong>BetaNYC</strong></a> for hosting the data and developing the code for version 2. Previous versions were made possible by The Lily Auchincloss and PEPSI foundations, the Manhattan Borough President and the New York City Council. The <a href="https://lilynyc.org/"><strong>LILY AUCHINCLOSS FOUNDATION</strong></a>'s generous grant helped to write the vehicular analysis modules.</p>
		<p>This application is the result of four iterations of a mapping initiative started by Transportation Alternatives in 2006 and continued by <a href="https://github.com/talos/nypd-crash-data-bandaid">John Krauss</a>. The previous version of the application with charts was built in 2017 by Chris Henrick and <a href="https://greeninfo.org"><strong>GreenInfo Network</strong></a> with CARTO. The current version was developed by BetaNYC and Noel Hidalgo.</p>
		<p><a href="http://chekpeds.com/"><strong>CHEKPEDS</strong>{' '}</a>is a 501(c)(3) non-profit organization founded in 2005 that advocates for pedestrian safety, primarily focusing on the west side of Manhattan. Data has played a critical role in the coalition's success in highlighting the concentration of fatalities and injuries to the authorities. This resulted in the DOT installing traffic calming features in the area, including bike lanes, protected pedestrian crossings and traffic calming measures. You may <a href="mailto:excom@chekpeds.com?subject=NYC%20Crash%20Mapper"><strong>email CHEKPEDS</strong></a> regarding any questions or concerns about NYC Crash Mapper.</p>
		{@render up()}
		<h3 id="disclaimer">Disclaimer</h3>
		<p>Crash Mapper has no legal bearing and is intended for informational purposes only.</p>
		<h3 id="copyright">Copyright</h3>
		<p>NYC Crash Mapper &copy; CHEKPEDS {new Date().getFullYear()}</p>
		{@render up()}
	</section>

	<h2 id="betanyc">From BetaNYC</h2>
	<p class="by">The words in this part are BetaNYC's.</p>

	<!-- Not CHEKPEDS's copy. One place for each word, and only what the site said before (#65, #83, #84, #99, #122-#124). -->
	<section aria-labelledby="glossary">
		<h3 id="glossary">Glossary</h3>
		<p>What the words on the map and the charts mean.</p>

		<details class="fold">
		<summary><h4 id="g-crashes">Crashes</h4></summary>
		<dl>
			<dt>No Injury / Fatality</dt>
			<dd>The button for crashes where nobody was counted as injured or killed.</dd>
			<dt>Unknown</dt>
			<dd>People NYPD did not list as a pedestrian, cyclist or motorist. They are in the totals. CHEKPEDS calls them “Other” and <a href="#about-crash-mapper">says more</a>.</dd>
			<dt>Other / Unspecified</dt>
			<dd>A vehicle that is none of the other seven types, or a crash with no vehicle type.</dd>
			<dt>Where a crash is</dt>
			<dd>The spot where NYPD placed the crash.</dd>
		</dl>
		</details>

		<details class="fold">
		<summary><h4 id="g-areas">Areas</h4></summary>
		<dl>
			<dt>Community board</dt>
			<dd>The City has 59. Rank shows 71: the other 12 are large parks and airports that belong to no board, such as Central Park or
				LaGuardia Airport. NYC Planning calls them Joint Interest Areas.</dd>
			<dt>Neighborhood (NTA)</dt>
			<dd>One of NYC Planning's 2020 Neighborhood Tabulation Areas.</dd>
			<dt>Custom: an area you draw</dt>
			<dd>Your own shape on the map. You can have two. The map shows the crashes inside both, added together. A crash inside
				both areas counts once there.</dd>
		</dl>

		{@render up()}
		</details>

		<details class="fold">
		<summary><h4 id="g-intersections">Intersections</h4></summary>
		<dl>
			<dt id="the-500">The 500 intersections</dt>
			<dd>
				<p>The 500 intersections with the most crashes that injured or killed someone.</p>
				<ul>
					<li>Their numbers on the map and charts are for the dates you choose. So an intersection can show fewer crashes for other
						dates.</li>
					<li>A crash within 90 feet of two intersections on the list counts for both.</li>
					<li>Between rebuilds the same 500 stay on the map. Their crash numbers update every night.</li>
				</ul>
			</dd>
			<dt id="top-50">Top 50</dt>
			<dd>The 50 with the most such crashes in one community board. Parks and airports have their own lists, which can be short.</dd>
			<dt id="top-20">Top 20</dt>
			<dd>
				<p>On the Rank page: the 20 with the most such crashes in one borough, district, neighborhood, precinct, community board or
					area you draw.</p>
				<ul>
					<li>A few small places, mostly parks and cemeteries, have fewer than 20.</li>
					<li>An intersection is in a drawn area's list when its center is inside your shape.</li>
				</ul>
			</dd>
			<dt id="all-lists">All three lists</dt>
			<dd>
				<ul>
					<li>They count the same 24 months{#if w}: {w.start} to {w.end}{/if}.</li>
					{#if w}<li>They were built {w.built}. They are rebuilt every year, next around {w.next}.</li>{/if}
					<li>An intersection on the line between two areas is in the top 50 or top 20 of both.</li>
					<li><a href="{changes}#intersections">How BetaNYC picks them</a>.</li>
				</ul>
			</dd>
		</dl>

		{@render up()}
		</details>

		<details class="fold">
		<summary><h4 id="g-parking">Illegal parking (311)</h4></summary>
		<dl>
			<dt>311 complaint</dt>
			<dd>A report someone made to 311. It is not a proven violation, and it does not mean a ticket was written. Where people report
				more, more shows up: reporting differs from one neighborhood to the next.</dd>
		</dl>
		</details>

		<details class="fold">
		<summary><h4 id="g-summonses">Traffic summonses (NYPD)</h4></summary>
		<dl>
			<dt>Summons</dt>
			<dd>A moving-violation summons that NYPD wrote. It is an enforcement record, not a crash. It shows where officers wrote
				summonses, which depends on where they were sent.</dd>
			<dt>Where a summons is</dt>
			<dd>{POINT_NOTE}</dd>
			<dt>Station house</dt>
			<dd>
				<p>A blue shield on the map: one of NYPD's 78 precinct station houses (the 77 numbered precincts and Central Park). The map
					shows no numbers about the houses.</p>
				<p>Some summons piles sit on a station house's block, so they may show where summonses were written up rather than where people were
					stopped. The data does not say which.</p>
			</dd>
			<dt>State law, City rule</dt>
			<dd>On the map's cards, “State law” is the NYS Vehicle and Traffic Law and “City rule” is the NYC Traffic Rules.</dd>
			<dt id="codes">Violation code</dt>
			<dd>
				<p>The law or rule on a summons, as a code.</p>
				<p>NYPD publishes the codes without words. The words here are the NYS Department of Motor Vehicles' own, so some are short or
					clipped. “No words” means one of three things: DMV's list does not have that code, DMV gives it two meanings, or NYPD uses
					it under two laws.</p>
				<p>This is not legal advice. The law itself is the official record.</p>
				<label class="find">Find a code or word<input type="search" bind:value={find} placeholder="1110A or helmet" /></label>
				{#each codeList(CODES, find) as l (l.name)}
					<details open={!!find.trim()}><summary>{l.name} ({l.rows.length})</summary>
						<ul class="codes">{#each l.rows as [c, words] (c)}<li><b>{c}</b> <span>{words ?? 'No words'}</span></li>{/each}</ul>
					</details>
				{:else}<p role="status">No code or word matches.</p>{/each}
			</dd>
		</dl>
		</details>
		{@render up()}
	</section>

	<section aria-labelledby="changes">
		<h3 id="changes">What BetaNYC changed</h3>
		<p>BetaNYC modified the data to put it on this map. <a href={changes}>What BetaNYC changed</a> says how, dataset by dataset,
			with every source.</p>
		{@render up()}
	</section>

	<!-- True to static/js/betanyc-count.js, src/app.html, layers/basemap.js, Modal.svelte and address.js. When a page asks a new
	     server for a file, add it here. -->
	<section aria-labelledby="visits">
		<h3 id="visits">How BetaNYC counts visits</h3>
		<p>BetaNYC counts the visits to this site, in BetaNYC's account at <a href="https://www.goatcounter.com">GoatCounter</a>, an
			open-source visit counter that uses no cookies. <a href="https://beta.nyc/privacy-policy">BetaNYC's privacy policy</a> applies to
			these counts.</p>
		<p>Each time a page loads, your browser sends GoatCounter:</p>
		<ul>
			<li>the page's address, without anything after a ? or #;</li>
			<li>the page title;</li>
			<li>the site you came from: only its name, or the page's address if it was a page on this same site;</li>
			<li>your screen width;</li>
			<li>whether a program is running the browser, as in a test;</li>
			<li>your browser's and system's name and version, and your language.</li>
		</ul>
		<p>The map's view, its filters and any street address you pick are in the part of the page's address after the ? or #, so they are not sent to GoatCounter.</p>
		<p>What GoatCounter does with it:</p>
		<ul>
			<li>It works out your country from your IP address. It does not store your IP address.</li>
			<li>To tell a new visit from a repeat one, it holds your IP address and browser in memory for up to 8 hours.</li>
			<li>It adds up the visits by hour and by day.</li>
		</ul>
		<p>Read more: <a href="https://www.goatcounter.com/help/privacy">GoatCounter's privacy notes</a>.</p>

		<h4 id="outside-servers">Other servers</h4>
		<p>The pages and the data come from BetaNYC's account at GitHub Pages. Your browser also asks these servers for files:</p>
		<ul>
			<li><strong>Google Fonts</strong> (fonts.googleapis.com and fonts.gstatic.com), on every page: the letters.</li>
			<li><strong>OpenFreeMap</strong> (tiles.openfreemap.org), on the map: the street map for the part of the city on your screen.</li>
			<li><strong>Vimeo</strong> (player.vimeo.com), only when you open Help: the videos. Vimeo uses Cloudflare
				(challenges.cloudflare.com) to check for robots, and sets cookies.</li>
		</ul>
		<p>Each of these servers can see your IP address, as any website can.</p>
		<p>The address search runs in your browser. What you type is not sent. The page loads one file of addresses from GitHub Pages,
			picked by the house number.</p>
		<p>If you pick an address, the map's link keeps it, after the #. Anyone you give the link to sees that address. Clear the search, and it
			is gone from the link.</p>
		{@render up()}
	</section>

	<section aria-labelledby="ai">
		<h3 id="ai">How BetaNYC used AI tools</h3>
		<p>BetaNYC staff rebuilt Crash Mapper with the help of Claude, an AI coding assistant made by Anthropic. BetaNYC
			tells you this under its <a href="https://beta.nyc/about/ai-policy">AI policy</a>.</p>
		<ul>
			<li><strong>BetaNYC staff</strong> gave the AI tool its tasks and chose which of its changes to use.</li>
			<li><strong>BetaNYC staff</strong> tested this version of NYC Crash Mapper (2.0) before it was published, and finished on December 27, 2026.</li>
			<li><strong>The AI tool</strong> read the original Crash Mapper's open source code, drafted the code, tests and documentation
				(including BetaNYC's words on this page), and checked the site in a headless browser (one with no window).</li>
		</ul>
		<p>Changes were checked by automated tests. The AI tool also suggested the small
			corrections to CHEKPEDS's text.</p>
		<p>The site itself uses no AI. Ordinary code adds up the numbers from the data.</p>
		{@render up()}
	</section>
</AboutShell>

<style>
	.by { font-style: italic; }
	/* the two, side by side where there is room, the same in every way */
	ul.who.who { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: 20px 32px; list-style: none; padding: 0; margin-bottom: 24px; }
	ul.who.who li { margin: 0; } ul.who.who li p { margin: 0 0 6px; } .who strong { font-size: 18px; }
	/* CHEKPEDS's paragraphs that begin with a name in capitals */
	p.start.start { margin-top: 32px; } h3 + p.start.start { margin-top: 0; } .start > strong:first-child { font-size: 18px; letter-spacing: .03em; }
	.find { display: block; margin: 10px 0 6px; font: 500 14px var(--roboto); }
	.find input { display: block; width: 100%; max-width: 24rem; height: 44px; margin-top: 4px; padding: 0 10px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine); font: 16px var(--roboto); }
	.find input::placeholder { color: var(--hint); opacity: 1; }
	dd details { margin: 0; } dd summary { min-height: 44px; display: list-item; padding: 11px 0; cursor: pointer; }
	.codes { list-style: none; padding: 0; margin: 0 0 8px; font-size: 14px; }
	.codes li { display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 8px; margin: 0; padding: 4px 0; border-bottom: 1px solid var(--line); }
</style>
