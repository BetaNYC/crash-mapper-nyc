<script>
	// The original StatsLegend: date range, total, injury and fatality counters,
	// contributing factors and the legend. Same labels.
	import { dayRange } from './range.js';
	/** @type {{ stats: any, factors: any[], loading?: string, startDate: string, endDate: string, maxDate: string, note: string }} */
	let { stats, factors, loading = '', startDate, endDate, maxDate, note } = $props();
	const days = $derived(dayRange(startDate, endDate, maxDate));
	const n = (v) => (stats ? (v ?? 0).toLocaleString() : '–'); // no numbers yet: still loading, `loading` says how far
</script>

<h6 class="stats-title">From {days[0]} – {days[1]}</h6>
<h6 class="stats-title total">{stats ? `${n(stats.total_crashes)} Total Crashes` : `Loading…${loading}`}</h6>
{#each [['Injuries', 'injured'], ['Fatalities', 'killed']] as [title, h]}
	<h6 class="stats-title">{title}</h6>
	<div class="counter">
		<div><p>{n(stats?.[`cyclist_${h}`])}</p><p>Cyclist</p></div>
		<div><p>{n(stats?.[`pedestrian_${h}`])}</p><p>Ped</p></div>
		<div><p>{n(stats?.[`motorist_${h}`])}</p><p>Motorist</p></div>
		<div><p>{n(stats?.[`other_${h}`])}</p><p>Unknown</p></div>
		<div class="tot"><p>{n(stats?.[`persons_${h}`])}</p><p>Total</p></div>
	</div>
{/each}
<h6 class="stats-title">Contributing Factors</h6>
<ul class="factors">
	{#each factors.filter((f) => f.factor !== 'Unspecified').slice(0, 5) as f}
		<li><span class="num">{n(f.count_factor)}</span><span>{f.factor}</span></li>
	{/each}
</ul>
<h6 class="stats-title">Legend</h6>
<div class="legend">
	<span><i style="background:var(--orange-red)"></i>Fatality</span>
	<span><i style="background:var(--orange)"></i>Injury</span>
	<span><i style="background:var(--yellow-orange)"></i>None</span>
</div>
<p class="note">{note}</p>

<style>
	.stats-title { font-weight: 500; text-transform: uppercase; font-size: 13px; margin: 12px 0 6px; }
	.total { font-size: 15px; font-weight: 700; margin-top: 4px; }
	.counter { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); text-align: center; }
	.counter p { margin: 0; font-size: 12.5px; }
	.counter p:first-child { font-size: 15px; }
	.tot { font-weight: 700; }
	.factors { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 3px; }
	.factors li { display: flex; gap: 12px; padding: 7px 10px; border-bottom: 1px dashed var(--line); font-size: 13px; }
	.factors li:last-child { border-bottom: 0; }
	.num { flex: 0 0 52px; text-align: right; font-variant-numeric: tabular-nums; }
	.legend { display: flex; gap: 18px; flex-wrap: wrap; font-size: 13px; }
	.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; }
	.note { font-size: 11.5px; opacity: .8; margin: 12px 0 0; }
</style>
