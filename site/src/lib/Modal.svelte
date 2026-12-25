<script>
	// The original pop-up pages (nyc-crash-mapper src/components/Modal/, AboutCopy.js, HelpCopy.js).
	// Titles from ModalContent.js; text copied word for word, CHEKPEDS's own copy. The one
	// addition is the prototype note at the top of About, which says how this rebuild differs.
	import { onMount } from 'svelte';
	import { ixWords } from './ixlist.js';
	import { ix } from './ixstate.svelte.js';
	import { codeList } from './summons.js';
	/** @type {{ type: string, minDate?: string, onclose: () => void }} */
	let { type, minDate = '', onclose } = $props();

	const TITLE = {
		about: 'About NYC Crash Mapper', help: 'How to Use Crash Mapper', copyright: 'Copyright',
		disclaimer: 'Disclaimer', 'share-fb': 'Share on Facebook', 'share-tw': 'Share on Twitter', 'share-url': 'Share this view'
	};
	const VIDEOS = [
		['254240475', 'Crashmapper Navigation', 'Analyze crash data like a pro. With a few clicks, master the information contained in the NYC Open Data Collision dataset, collected by NYPD. Choose a data view, filter by dates, geographies and crash type and get maps, charts and information summaries. Share with others.'],
		['255986407', 'Crashmapper Custom Map', 'How is my area of focus (corridor, school zone, business improvement district) faring in terms of traffic safety?'],
		['255986627', 'Crashmapper Trend', 'How does my neighborhood compare to others and to the borough in terms of traffic safety?'],
		['255986283', 'Crashmapper Compare', 'How has traffic safety changed in my neighborhood since a past period? Are the traffic calming measures working?'],
		['255986528', 'Crashmapper Rank', 'How is this dangerous intersection ranked in the district, borough or city overall? Are we concentrating our efforts on the most dangerous intersections?'],
		['414577873', 'Crashmapper Vehicle Filter', 'Do many crashes involve certain type of vehicles? Is there a category of vehicles more dangerous to vulnerable users as they cause more fatalities and injuries? Is it specific to an area when enforcement should be increased?']
	];

	const w = $derived(ixWords(ix.m));
	const LAYER_NAME = { city_council: 'City Council districts', community_board: 'Community districts',
		neighborhood: 'Neighborhood Tabulation Areas (2020)', nypd_precinct: 'Police precincts',
		senate: 'State Senate districts', assembly: 'State Assembly districts' };
	const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
	const since = minDate ? `${MONTHS[+minDate.slice(5, 7) - 1]} ${minDate.slice(0, 4)}` : 'November 2023';
	let copied = $state(false);
	let find = $state(''); // Help's code list (#122)
	const href = typeof location === 'undefined' ? '' : location.href;
	const fb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(href)}`;
	// The original used twitter.com/home?status=, which no longer works; intent/tweet is the current form.
	// All three share the full address, so the view and every filter the reader picked come along.
	const tw = `https://twitter.com/intent/tweet?url=${encodeURIComponent(href)}`;

	async function copy() {
		try { await navigator.clipboard.writeText(href); copied = true; } catch {}
	}
	let dialog;
	onMount(() => {
		const node = dialog;
		node.showModal();
		// Chromium otherwise tabs from the last control into the browser toolbar.
		node.addEventListener('keydown', (e) => {
			if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
			const controls = node.querySelectorAll('button, a[href], input, iframe');
			const first = controls[0], last = controls[controls.length - 1];
			if (e.target !== (e.shiftKey ? first : last)) return;
			e.preventDefault();
			(e.shiftKey ? last : first).focus();
		});
		// Backdrop clicks target the dialog too. Keep clicks in its padding inside.
		node.addEventListener('click', (e) => {
			if (e.target !== node) return;
			const { left, right, top, bottom } = node.getBoundingClientRect();
			if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) node.close();
		});
		return () => {
			node.close();
			// The About dropdown and phone menu remove their items on selection.
			// The last match: a chart page has its own header, drawn over the map's.
			if (document.activeElement === document.body)
				[...document.querySelectorAll('button[aria-haspopup="menu"], button[aria-label="Menu"]')].at(-1)?.focus();
		};
	});
</script>

<dialog bind:this={dialog} class="modal" aria-labelledby="modal-title" {onclose}>
	<button class="close" aria-label="Close" onclick={() => dialog.close()}>×</button>
	<h5 id="modal-title">{TITLE[type]}</h5>

	{#if type === 'about'}
		<div class="note">
			<strong>About this prototype.</strong> This is an open source rebuild of NYC Crash Mapper by BetaNYC, made to keep
			CHEKPEDS's tool running without CARTO. It reads NYC Open Data
			(<a href="https://data.cityofnewyork.us/d/h9gi-nx95">Motor Vehicle Collisions – Crashes</a>, NYPD) every night and
			currently holds crashes from {since} on.{#if w}{' '}The 500 intersections are picked by BetaNYC from NYPD crash data and
			NYC Planning's LION street map, release {w.release}, with the original Crash Mapper's method, along with the top 50 in each
			community board and in each large park and airport. Both are rebuilt every year; these lists were built {w.built}.{/if}{#if ix.b}{' '}Community boards, council, Assembly and State Senate districts,
			neighborhoods (2020 Neighborhood Tabulation Areas) and police precincts use NYC Planning's
			release {ix.b.release.toUpperCase()} lines (shoreline-clipped), from its <a href="https://www.nyc.gov/content/planning/pages/resources/datasets">Bytes of the Big Apple</a> files,
			and every crash since 2012 is placed in today's lines. The address search and the NYPD station houses use NYC Planning's
			address file (PAD) from the same release. The original used older lines, so district numbers can differ from
			crashmapper.org.{/if}{' '}Three layers can go on the map next to the crashes, never blended with them into a score:
			illegal parking reports to 311 (NYC 311, through BetaNYC's BoardStat), traffic summonses (NYPD, <a href="https://data.cityofnewyork.us/d/57p3-pdcj">Moving Violation B Summons</a>,
			year to date and <a href="https://data.cityofnewyork.us/d/bme5-7ty4">historic</a>, on NYC Open Data) and NYPD station houses
			(<a href="https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page">NYPD's precincts page</a>). BetaNYC modified each one to
			put it on the map; How to Use says how. Everything below is CHEKPEDS's text from crashmapper.org.
		</div>
		<h6>TAKE ACTION</h6>
		<ul>
			<li><p>Start a <a href="https://campaigns.transalt.org/new"><strong>PETITION</strong></a> to raise the profile of your traffic problems</p></li>
			<li><p>Start a <a href="https://www.transalt.org/organize"><strong>CAMPAIGN</strong></a> to obtain the installation of traffic safety features in your area</p></li>
			<li><p>Get traffic safety <a href="http://visionheroinc.org"><strong>EDUCATION</strong></a> for your school</p></li>
			<li><p><a href="https://www.transalt.org/familiesforsafestreets"><strong>JOIN</strong></a> families of other victims to seek traffic justice</p></li>
			<li><p>Report a crash to the <a href="mailto:tips@streetsblog.org"><strong>PRESS</strong></a>.</p></li>
		</ul>
		<h6>GET MORE INFORMATION</h6>
		<ul>
			<li><p><a href="http://www.nycvzv.info"><strong>TRAFFIC CALMING</strong></a> features installed in your neighborhood</p></li>
			<li><p>Vision Zero (zero traffic deaths) Pedestrian Safety Action <a href="http://www.nyc.gov/html/dot/html/pedestrians/ped-safety-action-plan.shtml"><strong>PLANS</strong></a></p></li>
			<li><p>Vision Zero <a href="http://www1.nyc.gov/site/visionzero/initiatives/initiatives.page"><strong>REPORT CARDS</strong></a></p></li>
			<li><p><a href="http://www.nyc.gov/html/dot/html/contact/contact-form.shtml"><strong>CONTACT</strong></a> the Department of Transportation</p></li>
			<li><p>Get <a href="mailto:excom@chekpeds.com?subject=NYC%20Crash%20Mapper"><strong>ANSWERS</strong></a> to any question on NYC Crash Mapper</p></li>
		</ul>
		<h6>ABOUT CRASH MAPPER</h6>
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
	{:else if type === 'help'}
		<div class="help">
			{#each VIDEOS as [id, title, text]}
				<div class="row">
					<iframe title={title} src="https://player.vimeo.com/video/{id}" width="480" height="270" frameborder="0" allowfullscreen loading="lazy"></iframe>
					<div><h6>{title}</h6><p>{text}</p></div>
				</div>
			{/each}
			<!-- Added in this rebuild (#65): not CHEKPEDS's copy. -->
			{#if w}
				<div class="added" id="help-intersections">
					<h6>The 500 intersections</h6>
					<p><strong>How they are picked.</strong> BetaNYC draws a circle with a 90-foot radius around every street corner in NYC
						Planning's LION street map ({w.release}): {w.corners} corners where two or more streets meet. Highways, ramps and
						paths are left out. Corners less than 50 feet apart, often one crossing drawn twice, count as one place. For each
						place BetaNYC counts the crashes that injured or killed at least one person in the 24 months from {w.start} to
						{w.end}, and keeps the 500 with the most. This is the original Crash Mapper's method. GreenInfo Network, which built
						it for CHEKPEDS, planned to refresh the list by hand every year or two.</p>
					<p><strong>When it changes.</strong> The list was built {w.built} and is rebuilt every year, next around {w.next}.
						Between rebuilds the same 500 stay on the map, and their crash numbers update every night.</p>
					<p><strong>What the numbers mean.</strong> The numbers on the map and charts are for the dates you choose. The list was
						picked from {w.start} to {w.end}, so an intersection can show fewer crashes for other dates. A crash within 90 feet
						of two intersections on the list counts for both.</p>
					<p><strong>The top 50 in each community board.</strong> Pick a community board on the map and turn on
						<strong>Top intersections</strong> under Map Options to see its own list: the 50 intersections in that board with the most crashes that injured or killed someone, counted the
						same way over the same 24 months, with the people injured and killed (pedestrians, cyclists, motorists). An
						intersection on the line between two boards is in both boards' lists. Boards use NYC Planning's community district
						lines{#if ix.b} (release {ix.b.release}){/if}. The large parks and airports that belong to no board (NYC Planning's
						Joint Interest Areas, such as Central Park or LaGuardia Airport) get their own lists, picked the same way. NYC
						Planning's street map has few corners inside some of them, so their lists can be short, and many of their crashes are
						on highways and parkways, which have no corners on the map; each of those lists says how many crashes it cannot
						count. Crashes without a location are in no list. It is rebuilt with the 500 every year. On the map the list shows as
						numbered rings; click or tap a ring for its rank and its counts over those 24 months.</p>
					<p><strong>The top 20 in any area.</strong> On the Rank page, pick a borough, a district, a neighborhood, a precinct or
						a community board to see its 20 worst intersections, counted the same way over the same 24 months. The filters and dates on that page do
						not change them. A few small places, mostly parks and cemeteries, have fewer than 20. An intersection on the line
						between two areas is in both lists.</p>
					<p><strong>The top 20 in an area you draw.</strong> Draw an area on the map, then open Rank to see its 20 worst
						intersections, counted the same way. An intersection is in your list when its center is inside your shape, so draw
						the line past the corners you want.</p>
					<p><strong>Why Rank shows 71 community boards.</strong> The City has 59 community boards. The other 12 are large parks
						and airports that belong to no board.</p>
					<p><strong>Sources.</strong> Crashes: NYPD, <a href="https://data.cityofnewyork.us/d/h9gi-nx95">Motor Vehicle Collisions –
						Crashes</a>, on NYC Open Data. Street corners: NYC Department of City Planning,
						<a href="https://www.nyc.gov/content/planning/pages/resources/datasets/lion">LION single-line street base map</a>,
						release {w.release}. BetaNYC built the list from these; it is not an official City list. NYC Planning makes no claim
						about LION's accuracy.</p>
				</div>
			{/if}
			<!-- Added in this rebuild (#84, #99, #101): not CHEKPEDS's copy. -->
			<div class="added" id="help-drawn">
				<h6>Areas you draw</h6>
				<p>Under Filter by Boundary, choose <strong>Custom</strong> and click the corners of your area. You can draw two, name them, draw them again or remove them, on the map or in Chart Options. Trend, Vehicle and Compare show each one on its own, next to the citywide numbers. The map shows the crashes inside both, added together; a crash inside both areas counts once there. A shared link keeps your areas and their names.</p>
			</div>
			<div class="added" id="help-fullscreen">
				<h6>Full-screen map</h6>
				<p>Press the <strong>full-screen map</strong> button (⤢, under the zoom buttons) to hide Map Options, the stats bar and the layer legend, and press it again (or Escape) to bring them back. Each one also folds on its own: the – on the legend, <strong>Hide stats</strong> above the stats bar, and the Map Options heading. On a phone the legend starts folded; tap <strong>Legend</strong> to open it. A shared link keeps what is hidden.</p>
			</div>
			<div class="added" id="help-summons">
				<h6>Traffic summonses (NYPD)</h6>
				<p>Turn on <strong>Traffic summonses (NYPD)</strong> under Map Options to see moving-violation summonses that NYPD wrote, for every kind of vehicle, on the same map as the crashes. They follow the map's dates and area. Zoomed out, dark teal circles add up the summonses nearby. Zoom in to see each summons as a small square, piled up at its point and colored by vehicle type: teal for cars and SUVs, purple for trucks and buses, light blue for bicycles, pink for e-bikes, e-scooters and mopeds, white for other or unclear codes. A pile stops at 12, its colors in proportion, with the total written above it. Tilt the map to see the piles stand up as columns as tall as their count, one band per vehicle type. Tap a pile to read it: how many, by vehicle type and by violation code. Switch vehicle types on and off, or keep only bike types (bicycles, e-bikes, e-scooters, mopeds; <a href="https://betanyc.github.io/bikestat/">BikeStat</a> maps those on its own).</p>
				<p>Illegal parking and summonses can be on together. Then the two piles at one spot stand side by side, parking on the left (round blue chips) and summonses on the right (square chips, colored by vehicle type), so neither hides the other. Tilted, every layer's piles share one height scale (the tallest pile in view, of any layer, sets it), so a taller column always means more, whichever layer it belongs to.</p>
				<p><strong>Where a point is.</strong> NYPD's point for the block or corner, not the exact spot. <strong>What a summons is.</strong> An enforcement record, not a crash: it shows where officers wrote summonses, which depends on where they were sent. The map shows no score or link between summonses and crashes; it only puts them side by side. NYC Traffic Rules are written "NYC" through 2024 and "NYCTRR" from 2024 on; the map shows them as one law.</p>
				<p>Source: NYPD, <a href="https://data.cityofnewyork.us/d/57p3-pdcj">Moving Violation B Summons (Year to Date)</a> and <a href="https://data.cityofnewyork.us/d/bme5-7ty4">(Historic)</a>, on NYC Open Data, from January 2018, updated by NYPD each quarter. BetaNYC modified it: NYC Open Data counts the summonses per point, vehicle type, law and code for each month (no single summons and no license plate is downloaded); a month in both datasets comes from Year to Date, unless Year to Date has only a few late rows for it; points outside the city are left off and counted; each point is rounded to about 1 meter, points within about 3 meters are joined, and each is placed in the same areas as the crashes. NYPD's datasets are the official record.</p>
			</div>
			<div class="added" id="help-codes">
				<h6>What the violation codes mean</h6>
				<p>Every code on the map's summonses, in words. NYPD publishes the codes without words. The words are the NYS Department of Motor Vehicles' own, from <a href="https://data.ny.gov/d/q4hy-kbtf">Traffic Tickets Issued: Four Year Window</a>, so some are short or clipped. BetaNYC joined the two lists, only where the code is exactly the same, and took the words out of capitals. "No words" means DMV's list does not have that code. On the map's cards, "State law" is the NYS Vehicle and Traffic Law and "City rule" is the NYC Traffic Rules. This is not legal advice; the law itself is the official record.</p>
				<p class="url"><input type="search" bind:value={find} placeholder="Find a code or word, such as 1110A or helmet" aria-label="Find a violation code" /></p>
				{#each codeList(find) as l (l.name)}
					<details open={!!find.trim()}><summary>{l.name} ({l.rows.length})</summary>
						<ul class="codes">{#each l.rows as [c, w] (c)}<li><b>{c}</b> <span>{w ?? 'No words'}</span></li>{/each}</ul>
					</details>
				{:else}<p>No code or word matches.</p>{/each}
			</div>
			<div class="added" id="help-stations">
				<h6>NYPD station houses</h6>
				<p>Turn on <strong>Traffic summonses (NYPD)</strong> and the map also shows a blue shield at each of NYPD's 78 precinct station houses (the 77 numbered precincts and Central Park). The layer ignores every filter and always shows every house. Some summons piles sit on a station house's block, so they may show where summonses were written up; the data does not say which. The map shows no numbers about the houses.</p>
				<p>Source: <a href="https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page">NYPD's precincts page</a> on nyc.gov, read 2026-12-04 for BetaNYC's BikeStat. BetaNYC placed each address with NYC Planning's address file (PAD){#if ix.b}, release {ix.b.release.toUpperCase()}{/if}. NYPD's page is the official record.</p>
			</div>
			{#if ix.b?.layers}
				<div class="added" id="help-districts">
					<h6>District lines</h6>
					<p>Every district on the map comes from one NYC Planning release, {ix.b.release.toUpperCase()}, shoreline-clipped, from {ix.b.publisher ?? "NYC Planning's Bytes of the Big Apple"}. Modified by BetaNYC: each file turned into the map's projection, and each district given its number or name as the identifier; the lines are not otherwise changed. NYC Planning's files are the official record. Neighborhoods show NYC Planning's own borough name.</p>
					<ul>
						{#each Object.entries(ix.b.layers) as [k, l]}
							<li><p>{LAYER_NAME[k] ?? k}: <a href={l.page}>dataset page</a>, <a href={l.url}>file</a>{#if l.open_data}, also on <a href="https://data.cityofnewyork.us/d/{l.open_data}">NYC Open Data</a>{/if}</p></li>
						{/each}
					</ul>
				</div>
			{/if}
			<!-- Added in this rebuild (#36): not CHEKPEDS's copy. -->
			<div class="added" id="help-parking">
				<h6>Illegal parking (311)</h6>
				<p>Turn on <strong>Illegal parking (311)</strong> under Map Options to see complaints about illegal parking on the same map as the crashes. They follow the map's dates and area, so you can see by eye whether they gather where crashes do. Zoomed out, blue circles add up the complaints nearby: the bigger the circle, the more complaints. Zoom in to see each complaint as a chip, piled up at its spot; a pile stops at 12 chips, with the total written above it. Tap a circle to zoom in, or a pile to read it. Every type of illegal parking complaint is shown, and you can switch types off.</p>
				<p>A 311 complaint is a report someone made to 311. It is not a proven violation, and it does not mean a ticket was written. Where people report more, more shows up: reporting differs from one neighborhood to the next. The map shows no score or link between parking and crashes; it only puts them side by side.</p>
				<p>Source: <a href="https://data.cityofnewyork.us/d/erm2-nwe9">311 Service Requests from 2020 to Present</a> (erm2-nwe9), published by NYC 311 on NYC Open Data. BetaNYC modified it: through <a href="https://www.beta.nyc/boardstat/">BoardStat</a>, it keeps only the Illegal Parking complaints that have a location, from January 2020 to the newest crash date, rounds each spot to about 1 meter, and places it in the same areas as the crashes. Data before 2020 is not included.</p>
			</div>
		</div>
	{:else if type === 'disclaimer'}
		<p>Crash Mapper has no legal bearing and is intended for informational purposes only.</p>
	{:else if type === 'copyright'}
		<p>NYC Crash Mapper &copy; CHECKPEDS {new Date().getFullYear()}</p>
	{:else if type === 'share-url'}
		<p>The current map view and any active filters may be shared using this URL:</p>
		<div class="url"><input type="text" aria-label="Link to this view" value={href} readonly onfocus={(e) => e.currentTarget.select()} /><button onclick={copy}>Copy</button></div>
		<span class="copied">{copied ? 'Copied!' : ''}</span>
		<p class="also">Or share it on <a rel="noopener noreferrer" target="_blank" href={fb}>Facebook</a> or <a rel="noopener noreferrer" target="_blank" href={tw}>Twitter</a>.</p>
	{:else if type === 'share-fb'}
		<p><a rel="noopener noreferrer" target="_blank" href={fb}>Share NYC Crash Mapper on Facebook</a></p>
	{:else if type === 'share-tw'}
		<p><a rel="noopener noreferrer" target="_blank" href={tw}>Share NYC Crash Mapper on Twitter</a></p>
	{/if}
</dialog>

<style>
	/* scss/components/_modal.scss */
	.modal::backdrop { background: rgba(255, 255, 255, .75); }
	.modal { margin: auto; max-width: none; width: min(760px, calc(100vw - 32px));
		max-height: calc(100vh - 60px); overflow-y: auto; background: #fff; border: 1px solid #999; border-radius: 4px; padding: 25px; color: var(--marine); }
	h5 { font-size: 20px; font-weight: 400; margin: 0 0 14px; padding-right: 30px; }
	h6 { font-size: 14px; font-weight: 700; margin: 16px 0 6px; }
	p { margin: 0 0 10px; font-size: 14px; line-height: 1.5; color: var(--marine); font-family: var(--nys-font-family-body); }
	ul { margin: 0 0 6px; padding-left: 20px; }
	li p { margin: 0 0 4px; }
	a { color: var(--marine-light); text-decoration: underline; }
	a:hover { text-decoration: underline; }
	.close { position: absolute; top: 10px; right: 10px; width: 32px; height: 32px; border-radius: 50%; border: 1px solid #aeaeae;
		background: #888; color: #fff; font-size: 22px; line-height: 1; cursor: pointer; padding: 0; }
	.note { background: #fff6d9; border-left: 4px solid var(--yellow-orange); padding: 10px 12px; margin-bottom: 14px; font-size: 13.5px; line-height: 1.5; }
	.help .row { display: grid; grid-template-columns: minmax(0, 480px) minmax(0, 1fr); gap: 16px; margin-bottom: 18px; }
	.help iframe { width: 100%; aspect-ratio: 16 / 9; height: auto; border: 0; }
	.help h6 { margin-top: 0; }
	.help .added { border-top: 1px solid #ddd; padding-top: 14px; }
	.url { display: flex; gap: 8px; }
	.url input { flex: 1; min-width: 0; height: 36px; padding: 0 8px; border: 1px solid #ccc; font: 13px var(--roboto); }
	.url button { height: 36px; padding: 0 14px; border: 0; border-radius: 4px; background: var(--yellow-orange); color: var(--marine); font-weight: 500; cursor: pointer; }
	details { margin: 0 0 8px; } summary { cursor: pointer; font-size: 14px; }
	.codes { list-style: none; padding: 0; margin: 6px 0 0; font-size: 13px; }
	.codes li { display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 8px; padding: 3px 0; border-bottom: 1px solid #ddd; }
	.copied { font-size: 13px; }
	@media (max-width: 767px) {
		.modal { padding: 20px 16px; }
		.help .row { grid-template-columns: 1fr; }
	}
</style>
