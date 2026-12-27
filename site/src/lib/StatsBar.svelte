<script>
	// The original StatsLegend bar along the bottom of the map (nyc-crash-mapper
	// src/components/StatsLegend): date range and total, Fatalities and Injuries counters,
	// Contributing Factors list, and the Legend with crash-count circles. Desktop only.
	import { dayRange } from './range.js';
	/** @type {{ stats: any, factors: any[], loading?: string, startDate: string, endDate: string, maxDate: string }} */
	let { stats, factors, loading = '', startDate, endDate, maxDate } = $props();
	const days = $derived(dayRange(startDate, endDate, maxDate));
	const n = (v) => (stats ? (v ?? 0).toLocaleString() : '–'); // no numbers yet: still loading, `loading` says how far
</script>

<div class="bar">
	<div class="c7">
		<div class="head">
			<h6>From {days[0]} – {days[1]}</h6>
			<h6 class="bold">{stats ? `${n(stats.total_crashes)} Total Crashes` : `Loading…${loading}`}</h6>
		</div>
		<div class="counters">
			{#each [['Fatalities', 'killed'], ['Injuries', 'injured']] as [title, h]}
				<div class="counter">
					<h6>{title}</h6>
					<div class="row">
						<div><p>{n(stats?.[`cyclist_${h}`])}</p><p>Cyclist</p></div>
						<div><p>{n(stats?.[`pedestrian_${h}`])}</p><p>Ped</p></div>
						<div><p>{n(stats?.[`motorist_${h}`])}</p><p>Motorist</p></div>
						<div><p>{n(stats?.[`other_${h}`])}</p><p>Unknown</p></div>
						<div class="bold"><p>{n(stats?.[`persons_${h}`])}</p><p>Total</p></div>
					</div>
				</div>
			{/each}
		</div>
	</div>
	<div class="c3">
		<h6 id="factors-h">Contributing Factors</h6>
		<!-- it scrolls, so a keyboard must reach it (#130) -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<ul class="factors" tabindex="0" aria-labelledby="factors-h">
			{#each factors as fx}
				<li title="{n(fx.count_factor)} {fx.factor}"><span class="num">{n(fx.count_factor)}</span><span class="type">{fx.factor}</span></li>
			{/each}
		</ul>
	</div>
	<div class="c2">
		<h6>Legend</h6>
		<div class="legend">
			<ul>
				<li><i style="background:var(--orange-red)"></i>Fatality</li>
				<li><i style="background:var(--orange)"></i>Injury</li>
				<li><i style="background:var(--yellow-orange)"></i>None</li>
			</ul>
			<!-- LegendContainer.js: the same four circles and labels -->
			<svg width="60" height="90" viewBox="-14 0 60 90" aria-label="Circle size: crashes at a location">
				<circle cx="0" cy="14" r="12.5" /><text x="16" y="18">&gt; 8</text>
				<circle cx="0" cy="43" r="9.67" /><text x="16" y="47">5</text>
				<circle cx="0" cy="65" r="6.83" /><text x="16" y="69">3</text>
				<circle cx="0" cy="83" r="4" /><text x="16" y="87">&lt;=2</text>
			</svg>
		</div>
	</div>
</div>

<style>
	/* Text sizes follow the bar's own width (container query units), so every label stays readable
	   from a 1024px laptop up (Noel's review, 2026-11-19: "Moto…", "Unkn…" were cut off). */
	.bar { container-type: inline-size; display: grid; grid-template-columns: 7fr 3fr 2fr; gap: 0 16px; height: 100%; padding: 6px 14px 6px 12px; }
	h6 { margin: 0; font-size: clamp(11px, 1.45cqi, 14px); font-weight: 500; text-transform: uppercase; padding: 2px 0 4px; }
	.bold { font-weight: 700; }
	.c7 { display: flex; flex-direction: column; min-width: 0; }
	.head { display: flex; justify-content: space-between; gap: 10px; }
	.head h6 { white-space: nowrap; } /* the full-day dates (#41) stay on one line (#45) */
	.counters { display: grid; grid-template-columns: 1fr 1fr; flex: 1; border-top: 1px solid var(--off-white); }
	.counter { min-width: 0; }
	.counter:nth-child(2) { border-left: 1px solid var(--off-white); padding-left: 10px; }
	.counter h6 { padding-top: 4px; }
	/* each column as wide as its own word, spread evenly: nothing is cut off */
	.row { display: flex; justify-content: space-around; gap: 4px; text-align: center; }
	.row p { margin: 0; font-size: clamp(10.5px, 1.4cqi, 13px); line-height: 1.5; white-space: nowrap; }
	.c3, .c2 { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
	.factors { list-style: none; margin: 0; padding: 0 5px; border: 1px solid var(--off-white); overflow-y: auto; flex: 1; min-height: 0; }
	.factors li { display: flex; border-bottom: 1px dashed var(--off-white); padding: 2px 0; font-size: clamp(10.5px, 1.35cqi, 13px); }
	.factors li:last-child { border: 0; }
	.num { flex: 0 0 52px; text-align: right; padding-right: 8px; font-variant-numeric: tabular-nums; }
	.type { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.legend { display: flex; justify-content: space-between; gap: 4px; }
	.legend ul { list-style: none; margin: 0; padding: 0 0 0 4px; font-size: 11px; display: flex; flex-direction: column; gap: 6px; padding-top: 6px; }
	.legend i { display: inline-block; width: 7px; height: 7px; border: .7px solid var(--off-white); border-radius: 50%; margin-right: 5px; }
	svg { flex: 0 0 auto; margin-top: -24px; }
	circle { fill: none; stroke: var(--off-white); stroke-width: 1; }
	text { fill: var(--off-white); font: 11px var(--roboto); }
	/* narrow bars: give the counters the room; the circle-size key goes, the color key stays */
	@container (max-width: 1000px) {
		.bar { grid-template-columns: 7fr 3.2fr 1fr; gap: 0 10px; padding-right: 8px; }
		.counter:nth-child(2) { padding-left: 6px; }
		.num { flex-basis: 42px; padding-right: 5px; }
		svg { display: none; }
	}
	/* narrower still (a ~900px window): smaller words, so the injury total stays clear of the
	   factors box (#45) */
	@container (max-width: 700px) {
		.row { gap: 2px; }
		.row p { font-size: 10px; }
		.counter:nth-child(2) { padding-left: 4px; }
	}
	/* narrow desktop windows (768 to 1000px, a tablet upright): the totals ran into the factors, and Total into
	   Cyclist. The two side columns shrink to their words. A window rule: a box cannot ask about its own width. */
	@media (max-width: 1000px) { .bar { grid-template-columns: minmax(0, 1fr) 130px 62px; gap: 0 8px; } }
	@media (max-width: 880px) {
		.bar { grid-template-columns: minmax(0, 1fr) 84px 58px; gap: 0 6px; padding: 6px 4px 6px 6px; }
		.head { gap: 6px; }
		.head h6 { font-size: 10.5px; letter-spacing: -.1px; }
		.row { gap: 0; }
		.row p { font-size: 9.8px; letter-spacing: -.1px; }
		.counter:nth-child(2) { padding-left: 2px; }
		.num { flex-basis: 34px; }
		.legend ul { padding-left: 0; }
		.legend i { margin-right: 3px; }
	}
	@media (max-width: 800px) { .bar { grid-template-columns: minmax(0, 1fr) 74px 54px; } .counters { grid-template-columns: auto auto; } .row { gap: 1px; } .row p { font-size: 9.2px; } }
</style>
