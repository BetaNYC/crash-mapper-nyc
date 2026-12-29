<script>
	// The pop-ups: How to Use (HelpCopy.js of nyc-crash-mapper; its videos and their text are CHEKPEDS's own copy) and
	// Share. About, Disclaimer and Copyright are on a page of their own (#154, src/routes/about/).
	import { onMount } from 'svelte';
	import { ABOUT } from './state/place.js';
	/** @type {{ type: string, onclose: () => void }} */
	let { type, onclose } = $props();

	const onAbout = location.pathname.includes('/about/'); // Help and Share open there too (#155)
	const TITLE = {
		help: 'How to Use Crash Mapper', 'share-fb': 'Share on Facebook', 'share-tw': 'Share on Twitter', 'share-url': onAbout ? 'Share this page' : 'Share this view'
	};
	const VIDEOS = [
		['254240475', 'Crashmapper Navigation', 'Analyze crash data like a pro. With a few clicks, master the information contained in the NYC Open Data Collision dataset, collected by NYPD. Choose a data view, filter by dates, geographies and crash type and get maps, charts and information summaries. Share with others.'],
		['255986407', 'Crashmapper Custom Map', 'How is my area of focus (corridor, school zone, business improvement district) faring in terms of traffic safety?'],
		['255986627', 'Crashmapper Trend', 'How does my neighborhood compare to others and to the borough in terms of traffic safety?'],
		['255986283', 'Crashmapper Compare', 'How has traffic safety changed in my neighborhood since a past period? Are the traffic calming measures working?'],
		['255986528', 'Crashmapper Rank', 'How is this dangerous intersection ranked in the district, borough or city overall? Are we concentrating our efforts on the most dangerous intersections?'],
		['414577873', 'Crashmapper Vehicle Filter', 'Do many crashes involve certain type of vehicles? Is there a category of vehicles more dangerous to vulnerable users as they cause more fatalities and injuries? Is it specific to an area when enforcement should be increased?']
	];

	let copied = $state(false);
	const href = location.href;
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
				[...document.querySelectorAll('button[aria-haspopup="menu"], button[aria-label="Menu"]')].at(-1)?.focus({ preventScroll: true });
		};
	});
</script>

<dialog bind:this={dialog} class="modal" aria-labelledby="modal-title" {onclose}>
	<button class="close" aria-label="Close" onclick={() => dialog.close()}>✕</button>
	<h5 id="modal-title">{TITLE[type]}</h5>

	{#if type === 'help'}
		<div class="help">
			{#each VIDEOS as [id, title, text]}
				<div class="row">
					<iframe title={title} src="https://player.vimeo.com/video/{id}" width="480" height="270" frameborder="0" allowfullscreen loading="lazy"></iframe>
					<div><h6>{title}</h6><p>{text}</p></div>
				</div>
			{/each}
			<!-- Added in this rebuild, not CHEKPEDS's copy: only how to use it. What the words mean, and what was done to the
			     data, is on About (#154), so nothing is said twice. -->
			<div class="added" id="help-words">
				<h6>What the words mean</h6>
				<p>The <a href="{ABOUT}#glossary" onclick={() => dialog.close()} data-sveltekit-reload>Glossary</a> on the About page explains the words on the map. <a href="{ABOUT}changes/" data-sveltekit-reload>What BetaNYC changed</a> lists every dataset, its source and what was done to it.</p>
			</div>
			<div class="added" id="help-intersections">
				<h6>Dangerous intersections</h6>
				<p>Pick a community board on the map and turn on <strong>Top intersections</strong> under Map Options to see its top 50. On the map the list shows as numbered rings; click or tap a ring for its rank and its counts.</p>
				<p>On the Rank page, pick a borough, a district, a neighborhood, a precinct or a community board to see its top 20. The filters and dates on that page do not change them. For your own area, draw it on the map, then open Rank. Draw the line past the corners you want.</p>
			</div>
			<div class="added" id="help-drawn">
				<h6>Areas you draw</h6>
				<p>Under Filter by Boundary, choose <strong>Custom</strong> and click the corners of your area. You can draw two, name them, draw them again or remove them, on the map or in Chart Options. Trend, Vehicle and Compare show each one on its own. A shared link keeps your areas and their names.</p>
			</div>
			<div class="added" id="help-compare">
				<h6>Compare two areas, or two time periods</h6>
				<p>On the Compare page, <strong>Two areas, same dates</strong> puts two areas side by side. Pick them by name in Chart Options, or draw your own. <strong>Two time periods</strong> shows the same place in Period A and in Period B, with the change between them.</p>
			</div>
			<div class="added" id="help-fullscreen">
				<h6>Full-screen map</h6>
				<p>Press the <strong>full-screen map</strong> button (⤢, under the zoom buttons) to hide Map Options, the stats bar and the layer legend, and press it again (or Escape) to bring them back. Each one also folds on its own: the – on the legend, <strong>Hide stats</strong> above the stats bar, and the Map Options heading. On a phone the legend starts folded; tap <strong>Legend</strong> to open it. A shared link keeps what is hidden.</p>
			</div>
			<div class="added" id="help-summons">
				<h6>Traffic summonses (NYPD)</h6>
				<p>Turn on <strong>Traffic summonses (NYPD)</strong> under Map Options to see moving-violation summonses that NYPD wrote, for every kind of vehicle, on the same map as the crashes. They follow the map's dates and area. Zoomed out, dark teal circles add up the summonses nearby. Zoom in to see each summons as a small square, piled up at its point and colored by vehicle type: teal for cars and SUVs, purple for trucks and buses, light blue for bicycles, pink for e-bikes, e-scooters and mopeds, white for other or unclear codes. A pile stops at 12, its colors in proportion, with the total written above it. Tilt the map to see the piles stand up as columns as tall as their count, one band per vehicle type. Tap a pile to read it: how many, by vehicle type and by violation code. Switch vehicle types on and off, or keep only bike types (bicycles, e-bikes, e-scooters, mopeds; <a href="https://betanyc.github.io/bikestat/">BikeStat</a> maps those on its own).</p>
				<p>Illegal parking and summonses can be on together. Then the two piles at one spot stand side by side, parking on the left (round blue chips) and summonses on the right (square chips, colored by vehicle type), so neither hides the other. The summonses also bring a blue shield at each NYPD station house, which ignores every filter. Tilted, every layer's piles share one height scale (the tallest pile in view, of any layer, sets it), so a taller column always means more, whichever layer it belongs to.</p>
			</div>
			<div class="added" id="help-parking">
				<h6>Illegal parking (311)</h6>
				<p>Turn on <strong>Illegal parking (311)</strong> under Map Options to see complaints about illegal parking on the same map as the crashes. They follow the map's dates and area, so you can see by eye whether they gather where crashes do. Zoomed out, blue circles add up the complaints nearby: the bigger the circle, the more complaints. Zoom in to see each complaint as a chip, piled up at its spot; a pile stops at 12 chips, with the total written above it. Tap a circle to zoom in, or a pile to read it. Every type of illegal parking complaint is shown, and you can switch types off.</p>
			</div>
		</div>
	{:else if type === 'share-url'}
		<p>{onAbout ? 'This page' : 'The current map view and any active filters'} may be shared using this URL:</p>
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
	.modal::backdrop { background: var(--veil); }
	.modal { margin: auto; max-width: none; width: min(760px, calc(100vw - 32px)); max-height: calc(100vh - 60px); overflow-y: auto; background: var(--grey); color: var(--off-white);
		border: 0; border-radius: 4px; padding: 20px 24px; box-shadow: var(--shadow-2); }
	h5 { font-size: 15px; font-weight: 500; text-transform: uppercase; margin: 0 -24px 16px; padding: 0 60px 16px 24px; border-bottom: 1px solid var(--off-white); }
	h6 { font-size: 14px; font-weight: 500; text-transform: uppercase; margin: 16px 0 6px; }
	p { margin: 0 0 10px; font-size: 14px; line-height: 1.5; }
	.close { position: absolute; top: 6px; right: 6px; width: 44px; height: 44px; border: 0; border-radius: 6px; background: none; color: var(--off-white); font-size: 18px; cursor: pointer; padding: 0; }
	.help .row { display: grid; grid-template-columns: minmax(0, 480px) minmax(0, 1fr); gap: 16px; margin-bottom: 18px; }
	.help iframe { width: 100%; aspect-ratio: 16 / 9; height: auto; border: 0; }
	.help h6 { margin-top: 0; }
	.help .added { border-top: 1px solid var(--line); padding-top: 14px; }
	.url { display: flex; gap: 8px; }
	.url input { flex: 1; min-width: 0; height: 44px; padding: 0 10px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine); font: 13px var(--roboto); }
	.url button { height: 44px; padding: 0 16px; border: 0; border-radius: 4px; background: var(--yellow-orange); color: var(--marine); font: 700 13px var(--roboto); cursor: pointer; }
	.url button:hover { background: var(--btn-hover); }
	.copied { font-size: 13px; }
	@media (max-width: 767px) {
		.modal { padding: 20px 16px; }
		h5 { margin: 0 -16px 16px; padding-left: 16px; }
		.help .row { grid-template-columns: 1fr; }
	}
</style>
