<script>
	// The top 50 intersections in one community district (#83), shown when a board is picked on
	// the map (Map Options) and on the chart pages (Chart Options). Counts are for the list's own
	// 24 months, from data/ix_cd.json; not for the dates picked.
	import { asset } from '$app/paths';
	import { areaTitle, boardRows, coverageLine, loadBoardIx } from './boardix.js';
	import { longDate, monthYear } from './ixlist.js';

	/** @type {{ cd: string, label: string, onfly?: (r: any) => void }} */
	let { cd, label, onfly } = $props();

	let data = $state(/** @type {any} */ (null));
	let failed = $state(false);
	$effect(() => {
		loadBoardIx(asset('/data/ix_cd.json')).then((d) => (data = d)).catch(() => (failed = true));
	});
	let rows = $derived(boardRows(data, cd));
	let area = $derived(data?.areas?.[cd]);
	let title = $derived(areaTitle(data, cd, label));
	let cover = $derived(coverageLine(data, cd, rows.length));

	const n = (v) => Number(v ?? 0).toLocaleString('en-US');
	/** "7 pedestrians, 3 cyclists, 9 motorists" (only the ones above zero; the rest of the total is "other"). */
	function modes(r, what) {
		const parts = [];
		const add = (v, one, many) => { if (v > 0) parts.push(`${n(v)} ${v === 1 ? one : many}`); };
		add(r[`pedestrians_${what}`], 'pedestrian', 'pedestrians');
		add(r[`cyclists_${what}`], 'cyclist', 'cyclists');
		add(r[`motorists_${what}`], 'motorist', 'motorists');
		const other = r[`persons_${what}`] - r[`pedestrians_${what}`] - r[`cyclists_${what}`] - r[`motorists_${what}`];
		add(other, 'other', 'others');
		return parts.join(', ');
	}
</script>

{#if failed}
	<p class="bix-msg">The list of this board's intersections did not load.</p>
{:else if data && area}
	<details class="bix" open>
		<summary>{rows.length ? `Top ${rows.length} intersections in ${title}` : `Intersections in ${title}`}</summary>
		{#if rows.length}
			<p class="bix-note">The {rows.length} intersections in this {area.jia ? 'park or airport' : 'board'} with the most crashes
				that injured or killed someone, from {monthYear(data.window_start)} to {monthYear(data.window_end)}, counting every crash
				within 90 feet of the corner. The numbers below are for those 24 months, not for the dates picked. An intersection on
				the edge is listed for both areas. BetaNYC built this list from NYPD crash data on NYC Open Data and NYC Planning's
				LION street map. It is not an official City list. Built {longDate(data.built)}, rebuilt every year.</p>
		{/if}
		{#if cover}<p class="bix-note cover">{cover}</p>{/if}
		{#if rows.length}
		<ol class="bix-list">
			{#each rows as r (r.cd_rank)}
				<li>
					<span class="rank">{r.cd_rank}</span>
					<div class="what">
						{#if onfly}
							<button class="name" onclick={() => onfly(r)} title="Show on the map">{r.name}</button>
						{:else}
							<span class="name">{r.name}</span>
						{/if}
						<span class="counts"><strong>{n(r.crashcount)}</strong> crash{r.crashcount === 1 ? '' : 'es'} ·
							<strong>{n(r.persons_injured)}</strong> injured{r.persons_injured ? ` (${modes(r, 'injured')})` : ''}{#if r.persons_killed}
								<span>{' · '}<strong>{n(r.persons_killed)}</strong> killed ({modes(r, 'killed')})</span>{/if}</span>
					</div>
				</li>
			{/each}
		</ol>
		{/if}
	</details>
{/if}

<style>
	/* Inherits the panel's text color: light on the dark desktop panels, dark in the phone sheets. */
	.bix { margin: 10px 0 0; border-top: 1px solid rgba(128, 128, 128, .5); padding-top: 8px; color: inherit; }
	.bix summary { cursor: pointer; font-weight: 700; font-size: 13px; text-transform: none; }
	.bix-note, .bix-msg { font-size: 12px; line-height: 1.45; margin: 6px 0 8px; }
	.bix-list { list-style: none; margin: 0; padding: 0; max-height: 380px; overflow-y: auto; }
	.bix-list li { display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 6px; padding: 5px 0; border-bottom: 1px solid rgba(128, 128, 128, .25); font-size: 12px; line-height: 1.35; }
	.rank { font-weight: 700; text-align: right; }
	.what { min-width: 0; }
	.name { display: block; font-weight: 500; overflow-wrap: anywhere; }
	button.name { border: 0; background: none; padding: 0; margin: 0; height: auto; color: inherit; font: inherit; font-weight: 500; text-align: left;
		cursor: pointer; text-decoration: underline; text-decoration-color: rgba(128, 128, 128, .6); }
	button.name:hover { text-decoration-color: currentColor; }
	.counts { display: block; opacity: .9; }
	.cover { font-style: italic; }
</style>
