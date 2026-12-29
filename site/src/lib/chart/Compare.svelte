<script>
	// Compare view (nyc-crash-mapper-chart-view components/DotGridCharts, containers/DotGridSums.jsx,
	// DotGridWrapper.jsx): Period A beside Period B for Citywide and each selected area. Totals with
	// the % change from B to A, then a row per person type. One circle per person hurt; filled
	// circles are deaths. Citywide shows totals only (issue 58 in the original: too many dots).
	// CHANGED (#156, a tester could not see how to compare two areas): two views to choose from. First, areas side by side for
	// one set of dates (Period A's); then the original's two time periods.
	import { format } from 'd3';
	import { asset } from '$app/paths';
	import { byType, fmtMonth, label } from './data.js';

	/** @type {{ ctx: any, c: any, slot?: string }} */
	let { ctx, c, slot = 'main' } = $props();
	const fmtN = format(',');
	// unknown: NYPD's people of no stated type (#74); grey, and no icon, since we cannot say who they were.
	const COLOR = { pedestrian: '#FFDB65', cyclist: '#FF972A', motorist: '#D96246', unknown: '#BDBDBD' };
	const ICON = { pedestrian: 'pedestrian', cyclist: 'bicycling', motorist: 'motorist' };
	const PEOPLE = ['pedestrian', 'cyclist', 'motorist', 'unknown'];
	const R = 5, SW = 2;

	const inRange = (rows, a, b) => rows.filter((d) => d.year_month >= a && d.year_month <= b);
	const monthsDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5));

	/** DotGridSums + DotGridWrapper totals for one entity and period. Only chosen crash types count. */
	function totals(rows, p) {
		const v = byType(inRange(rows, c[`${p}start`], c[`${p}end`]), ctx.fields);
		const sum = (k) => v.reduce((s, d) => s + (d[k] ?? 0), 0);
		const has = (k) => ctx.fields.includes(k);
		const out = { injured: 0, killed: 0 };
		for (const t of PEOPLE) {
			out[t] = { injured: has(`${t}_injured`) ? sum(`${t}_injured`) : -1, killed: has(`${t}_killed`) ? sum(`${t}_killed`) : -1 };
			out.injured += Math.max(0, out[t].injured);
			out.killed += Math.max(0, out[t].killed);
		}
		return out;
	}
	/** No crash type of this harm is on, so a 0 would read as "nobody". */
	const off = (g) => !Object.values(c.filterType[g]).some(Boolean);
	function change(a, b) {
		if (a === b) return 'No change';
		if (!b) return 'Up from 0'; // no percentage of nothing; common in a small drawn area
		const pct = (100 * (a - b)) / b;
		if (!isFinite(pct) || Math.abs(pct) < 1) return '<1% change';
		return `${pct > 0 ? '+' : '-'}${Math.round(Math.abs(pct))}% change`;
	}

	let blocks = $derived([
		['Citywide', ctx.citywide, false],
		...ctx.drawn.map((a) => [a.name, a.rows, true]), // #86: up to two drawn areas
		...(c.primary ? [[label(c.geo, c.primary), ctx.primary, true]] : []),
		...(c.secondary ? [[label(c.geo, c.secondary), ctx.secondary, true]] : [])
	].map(([label, rows, dots]) => ({ label, dots, A: totals(rows, 'p1'), B: totals(rows, 'p2') })));

	/** The chosen areas, two in a row; with fewer than two, an empty place asks for one. */
	let pairs = $derived.by(() => {
		const all = blocks.slice(1), out = [];
		for (let i = 0; i < Math.max(2, all.length); i += 2) out.push([all[i], all[i + 1]]);
		return out;
	});

	let width = $state(900);
	let colW = $derived(Math.max(100, (width - 60) / 2 - 10)); // two columns on phones too (#30)
	let mismatch = $derived(monthsDiff(c.p1start, c.p1end) !== monthsDiff(c.p2start, c.p2end) || c.p1start.slice(5) !== c.p2start.slice(5));
</script>

{#snippet grid(t, n)}
	{@const harmed = Math.max(0, n.injured) + Math.max(0, n.killed)}
	{@const cols = Math.max(1, Math.floor(colW / (R * 3)))}
	{@const rows = Math.ceil(harmed / cols)}
	<svg width={colW} height={rows * R * 3 + (R + SW) * 2} aria-hidden="true"> <!-- the numbers are in words above it -->
		<g transform="translate({R + SW},{R + SW})">
			{#each { length: harmed } as _, i}
				<circle cx={(i % cols) * R * 3} cy={Math.floor(i / cols) * R * 3} r={R} stroke={COLOR[t]} stroke-width={SW}
					fill={i + 1 <= Math.max(0, n.killed) ? COLOR[t] : 'none'} />
			{/each}
		</g>
	</svg>
{/snippet}

{#snippet dates(p)}{fmtMonth(c[`${p}start`])} – {fmtMonth(c[`${p}end`])}{/snippet}
{#snippet count(p)}{@const n = monthsDiff(c[`${p}start`], c[`${p}end`]) + 1}<span>({n} {n > 1 ? 'months' : 'month'})</span>{/snippet}

{#snippet sums(n, before)}
	<div class="sums">
		{#if off('fatality')}<h6>Deaths<br /><span class="pct">turned off</span></h6>{:else}<h6>{fmtN(n.killed)} killed<br /><span class="pct">{before ? change(n.killed, before.killed) : ''}</span></h6>{/if}
		{#if off('injury')}<h6>Injuries<br /><span class="pct">turned off</span></h6>{:else}<h6>{fmtN(n.injured)} injured<br /><span class="pct">{before ? change(n.injured, before.injured) : ''}</span></h6>{/if}
	</div>
{/snippet}

{#snippet person(t, n, dots)}
	<div class="chart">
		<div class="top">
			{#if ICON[t]}<img class="icon" src={asset(`/img/icons/${ICON[t]}.svg`)} alt="" width="35" height="35" />
			{:else}<span class="icon unknown" aria-hidden="true">?</span>{/if}
			<div>
				<h6 style:visibility={n.killed >= 0 ? 'visible' : 'hidden'}>{t} killed: <strong>{fmtN(Math.max(0, n.killed))}</strong></h6>
				<h6 style:visibility={n.injured >= 0 ? 'visible' : 'hidden'}>{t} injured: <strong>{fmtN(Math.max(0, n.injured))}</strong></h6>
			</div>
		</div>
		{#if dots}{@render grid(t, n)}{/if}
	</div>
{/snippet}

{#if slot === 'legend'}
	<!-- CompareLegend.jsx -->
	<svg class="clegend" viewBox="0 0 600 34" aria-label="Legend: filled circles are deaths, open circles are injuries">
		{#each ['fatality', 'injury'] as harm, r}
			{#each PEOPLE as t, i}
				<g transform="translate({7 + i * 150},{8 + r * 17})">
					<circle r="5" fill={harm === 'fatality' ? COLOR[t] : 'none'} stroke={harm === 'injury' ? COLOR[t] : 'none'} stroke-width="2" />
					<text x="10" y="4">{t} {harm}</text>
				</g>
			{/each}
		{/each}
	</svg>
{:else}
<!-- it scrolls, so a keyboard must reach it (#130) -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="compare" tabindex="0" role="region" aria-label={c.compare === 'areas' ? 'Areas, side by side' : 'Period A and Period B, side by side'} bind:clientWidth={width}>
	<div class="choice" role="group" aria-label="What to compare">
		{#each [['areas', 'Two areas, same dates'], ['periods', 'Two time periods']] as [k, words]}
			<button class:active={c.compare === k} aria-pressed={c.compare === k} onclick={() => { c.compare = k; ctx.onstate(); }}>{words}</button>
		{/each}
	</div>
	{#if c.compare === 'areas'}
		<div class="head"><h5>{@render dates('p1')}</h5><h6>Same dates for every area &nbsp;{@render count('p1')}</h6></div>
		{#each pairs as pair}
			<div class="row">
				{#each pair as b, i}
					<div class:area={pair[1]}>
						{#if b}<h5 class="title">{b.label}</h5>{@render sums(b.A)}
						{:else if blocks.length < 3}
							<div class="empty">
								<p>{i || blocks.length > 1 ? 'Add a second area' : 'Add the first area'}: pick one by name in Chart Options, or draw your own.</p>
								{#if pair.indexOf(undefined) === i}<button onclick={() => ctx.ondraw(ctx.drawn.length)}>Draw an area</button>{/if}
							</div>
						{/if}
					</div>
				{/each}
			</div>
			{#if pair[0]}
				{#each PEOPLE as t, ti}
					<div class="row" class:sectionbreak={ti === PEOPLE.length - 1}>
						{#each pair as b}{#if b}{@render person(t, b.A[t], true)}{/if}{/each}
					</div>
				{/each}
			{/if}
		{/each}
	{:else}
		<div class="row">
			{#each [['p1', 'Period A'], ['p2', 'Period B']] as [p, label]}
				<div class="head">
					<h5>{@render dates(p)}</h5>
					<h6>{label} &nbsp;{@render count(p)}</h6>
					{#if mismatch}<h6 class="warn">Select two periods with same start month and duration.</h6>{/if}
				</div>
			{/each}
		</div>
		{#each blocks as b}
			<h5 class="title">{b.label}</h5>
			<div class="row">{@render sums(b.A, b.B)}{@render sums(b.B)}</div>
			{#each PEOPLE as t, ti}
				<div class="row" class:sectionbreak={ti === PEOPLE.length - 1}>
					{#each ['A', 'B'] as p}{@render person(t, b[p][t], b.dots)}{/each}
				</div>
			{/each}
		{/each}
	{/if}
</div>
{/if}

<style>
	.clegend { width: 100%; max-width: 600px; height: auto; display: block; }
	.clegend text { font: 11px var(--roboto); fill: var(--off-white); text-transform: capitalize; }
	.compare { height: 100%; overflow-y: auto; padding: 10px 20px 30px; }
	.row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
	.area { display: flex; flex-direction: column; justify-content: space-between; } /* the totals line up when one name takes two lines */
	.choice { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
	button { min-height: 44px; border: 0; border-radius: 4px; padding: 6px 16px; background: var(--off-white); color: var(--marine-light); font: 500 14px var(--roboto); cursor: pointer; }
	button:hover { background: var(--btn-hover); color: var(--marine); }
	button.active { background: var(--yellow-orange); color: var(--marine); }
	.empty { margin-top: 14px; padding: 12px; border: 1px dashed var(--off-white); border-radius: 4px; }
	.empty p { margin: 0; font-size: 14px; line-height: 1.4; }
	.empty button { margin-top: 10px; }
	.row.sectionbreak { border-bottom: 2px solid var(--line); padding-bottom: 14px; margin-bottom: 6px; }
	.head h5 { margin: 0; font-size: 20px; font-weight: 400; }
	.head h6 { margin: 2px 0 10px; font-size: 14px; font-weight: 500; text-transform: uppercase; }
	.head span { text-transform: none; font-weight: 400; }
	.warn { color: var(--yellow-orange); text-transform: none !important; }
	.title { margin: 14px 0 6px; font-size: 20px; font-weight: 400; overflow-wrap: anywhere; }
	.sums { display: flex; flex-wrap: wrap; gap: 0 30px; }
	.sums h6 { margin: 0 0 8px; font-size: 16px; font-weight: 500; }
	.pct { font-size: 12px; font-weight: 400; opacity: .9; }
	.chart { min-width: 0; padding: 4px 0; }
	.top { display: flex; align-items: center; gap: 10px; }
	.icon { width: 35px; height: 35px; flex: 0 0 35px; }
	.top h6 { margin: 0; font-size: 13px; font-weight: 400; text-transform: capitalize; }
	svg { display: block; margin-top: 6px; }
	@media (max-width: 767px) {
		.compare { padding: 10px 14px 90px; }
		.row { gap: 12px; }
		.choice button { flex: 1 1 0; padding: 6px 8px; }
		.head h5, .title { font-size: 17px; }
		.head h6 { font-size: 12px; }
		.sums { gap: 0 14px; }
		.sums h6 { font-size: 14px; }
		.top { gap: 6px; }
		.icon { width: 28px; height: 28px; flex-basis: 28px; }
		.top h6 { font-size: 12px; }
	}
	.icon.unknown { width: 35px; height: 35px; flex: 0 0 35px; display: grid; place-items: center; border: 2px solid var(--unknown); border-radius: 50%; color: var(--unknown); font: 700 18px var(--roboto); box-sizing: border-box; }
</style>
