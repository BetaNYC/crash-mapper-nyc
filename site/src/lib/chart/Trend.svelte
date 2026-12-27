<script>
	// Trend view (nyc-crash-mapper-chart-view src/components/LineCharts/). The picked and drawn areas
	// use the left axis, the reference (Citywide or a borough) the right axis.
	// CHANGED (#125, asked for by a tester): one chart for one set of dates; the original drew Period A
	// and Period B. A drawn area has its own line; the original could only show it as the reference.
	import { scaleLinear, scalePoint, line, curveMonotoneX, max, format } from 'd3';
	import { byType, fmtMonth, monthsBetween, typeDisplay, REFERENCE_NAMES, label } from './data.js';

	/** @type {{ ctx: any, c: any, onstate: () => void }} */
	let { ctx, c, onstate } = $props();
	const fmtN = format(',');
	const M = { top: 10, right: 75, bottom: 22, left: 60 };

	const inRange = (rows, a, b) => rows.filter((d) => d.year_month >= a && d.year_month <= b);

	/** aggregateCrashSeries: blocks of N months, counted back from the newest so any short block is the oldest. */
	function aggregate(series, n) {
		if (n === 1) return series.map((d) => ({ ...d, start: d.year_month, end: d.year_month, len: 1 }));
		const rev = [...series].reverse(), out = [];
		for (let i = 0; i < rev.length; i += n) {
			const block = rev.slice(i, i + n).reverse();
			out.push({ year_month: block[block.length - 1].year_month, start: block[0].year_month, end: block[block.length - 1].year_month,
				len: block.length, count: block.reduce((s, d) => s + d.count, 0) });
		}
		return out.reverse();
	}

	/** Fill months with no rows so lines don't skip over them. Not after the newest month: that is no 0, its crashes are not out yet. */
	function fill(rows, a, b) {
		const by = new Map(rows.map((d) => [d.year_month, d]));
		return monthsBetween(a, b < ctx.maxMonth ? b : ctx.maxMonth).map((m) => by.get(m) ?? { year_month: m, count: 0 });
	}

	const mk = (rows) => aggregate(fill(byType(inRange(rows, c.p1start, c.p1end), ctx.fields), c.p1start, c.p1end), +c.trendAggMonths);
	let ref = $derived(mk(ctx.reference));
	// The left axis's lines. The drawn ones are dashed and dotted, so color is not the only cue.
	let lines = $derived([
		...ctx.drawn.map((a, i) => ({ name: a.name, color: a.color, dash: ['9 5', '2 5'][i], pts: mk(a.rows) })),
		...(c.primary ? [{ name: label(c.geo, c.primary), color: ctx.colors.primary, dash: null, pts: mk(ctx.primary) }] : []),
		...(c.secondary ? [{ name: label(c.geo, c.secondary), color: ctx.colors.secondary, dash: null, pts: mk(ctx.secondary) }] : [])
	]);
	let yMax = $derived(max(lines.flatMap((l) => l.pts), (d) => d.count) || 1);
	let y2Max = $derived(max(ref, (d) => d.count) || 1);
	// CHANGED: the original labeled these "Crashes", but the numbers add up people (byType in data.js).
	const any = (g) => Object.values(c.filterType[g]).some(Boolean);
	let people = $derived(`People ${[any('injury') && 'injured', any('fatality') && 'killed'].filter(Boolean).join(' or ')}`);
	let leftLabel = $derived(!ctx.drawn.length ? `${people} per ${typeDisplay(c.geo)}` : c.primary || c.secondary ? `${people} in each area` : `${people} in your area${ctx.drawn.length > 1 ? 's' : ''}`);
	const monthsDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5));

	let w = $state(800), h = $state(600);
	let titleH = $state(52);
	let chartH = $derived(Math.max(200, h - titleH - (w < 768 ? 100 : 30))); // phones: clear of the Chart Options button
	let hover = $state(/** @type {number | null} */ (null));
</script>

<div class="trend" bind:clientWidth={w} bind:clientHeight={h}>
	<div class="title" bind:clientHeight={titleH}>
		<h6>{fmtMonth(c.p1start)} — {fmtMonth(c.p1end)} ({monthsDiff(c.p1start, c.p1end) + 1} {monthsDiff(c.p1start, c.p1end) > 0 ? 'months' : 'month'})</h6>
		<span class="controls">
			<label>AGGREGATE EVERY
				<select value={String(c.trendAggMonths)} onchange={(e) => { c.trendAggMonths = +e.currentTarget.value; onstate(); }}>
					<option value="1">Month</option><option value="3">3 Months</option><option value="6">6 Months</option><option value="12">12 Months</option>
				</select>
			</label>
			<label>Benchmark
				<select value={c.reference} onchange={(e) => { c.reference = e.currentTarget.value; onstate(); }}>
					{#each Object.entries(REFERENCE_NAMES) as [k, name]}<option value={k}>{name}</option>{/each}
				</select>
			</label>
		</span>
	</div>
	{#if ref.length < 2}
		<p class="warning">A line needs more than one point. Drag an edge of the dates above to add months{+c.trendAggMonths > 1 ? ', or aggregate by month' : ''}.</p>
	{/if}
	<svg width={w} height={chartH} role="img" aria-label="{people} over time: {[ctx.referenceName, ...lines.map((l) => l.name)].join(', ')}">
		{#if ref.length}
		{@const iw = Math.max(100, w - M.left - M.right)}
		{@const ih = Math.max(60, chartH - M.top - M.bottom)}
		{@const x = scalePoint().domain(ref.map((d) => d.year_month)).range([0, iw])}
		{@const y = scaleLinear().domain([0, yMax]).nice().range([ih, 0])}
		{@const y2 = scaleLinear().domain([0, y2Max]).nice().range([ih, 0])}
		{@const ln = (yy) => line().x((d) => x(d.year_month) ?? 0).y((d) => yy(d.count)).curve(curveMonotoneX)}
		{@const step = Math.max(1, Math.ceil(ref.length / Math.max(2, Math.min(12, Math.floor(iw / 70)))))}
		<!-- step: at most 12 month labels, fewer when the chart is narrow (phones, #30), so they never overlap -->
		<g transform="translate({M.left},{M.top})">
			{#each y2.ticks(5) as t}<line class="grid" x1="0" x2={iw} y1={y2(t)} y2={y2(t)} />{/each}
			{#if lines.length}{#each y.ticks(5).filter(Number.isInteger) as t}<text class="tick" x="-8" y={y(t) + 4} text-anchor="end">{fmtN(t)}</text>{/each}{/if}
			{#each y2.ticks(5) as t}<text class="tick" x={iw + 8} y={y2(t) + 4}>{fmtN(t)}</text>{/each}
			{#each ref as d, i}
				{#if i % step === 0}<text class="tick" x={x(d.year_month)} y={ih + 16} text-anchor="middle">{fmtMonth(d.year_month)}</text>{/if}
			{/each}
			{#if lines.length}<text class="axis-label" transform="rotate(-90)" x={-ih / 2} y={-46} text-anchor="middle">{leftLabel}</text>{/if}
			<text class="axis-label" transform="rotate(90)" x={ih / 2} y={-iw - 62} text-anchor="middle">{people} {c.reference === 'citywide' ? 'citywide' : `in ${REFERENCE_NAMES[c.reference]}`}</text>
			<path class="line" d={ln(y2)(ref)} stroke={ctx.colors.reference} />
			{#each lines as l}<path class="line" d={ln(y)(l.pts)} stroke={l.color} stroke-dasharray={l.dash} />{/each}
			{#if hover !== null && ref[hover]}
				{@const d = ref[hover]}
				{@const hx = x(d.year_month) ?? 0}
				{@const rows = [`${ctx.referenceName}: ${fmtN(d.count)}`, ...lines.map((l) => `${l.name}: ${fmtN(l.pts[hover]?.count ?? 0)}`)]}
				{@const tw = Math.min(iw, Math.max(150, ...rows.map((r) => r.length * 6.6 + 16)))}
				<line class="hover-line" x1={hx} x2={hx} y1="0" y2={ih} />
				<g transform="translate({hx + 10 + tw > iw ? Math.max(0, hx - tw - 10) : hx + 10}, 6)">
					<rect class="tip" width={tw} height={20 + rows.length * 16} rx="3" />
					<text class="tip-t" x="8" y="15">{d.len > 1 ? `${fmtMonth(d.start)} – ${fmtMonth(d.end)}` : fmtMonth(d.year_month)}</text>
					{#each rows as r, i}<text class="tip-t" x="8" y={31 + i * 16}>{r}</text>{/each}
				</g>
			{/if}
			<rect class="overlay" width={iw} height={ih} role="presentation"
				onpointermove={(e) => {
					const px = e.clientX - e.currentTarget.getBoundingClientRect().left, n = ref.length;
					hover = Math.max(0, Math.min(n - 1, n > 1 ? Math.round((px / iw) * (n - 1)) : 0));
				}}
				onpointerleave={() => (hover = null)} />
		</g>
		{/if}
	</svg>
</div>

<style>
	.trend { height: 100%; overflow-y: auto; overflow-x: hidden; padding: 10px 0; }
	.title { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; padding: 6px 20px 4px; gap: 6px 10px; }
	.title h6 { margin: 0; font-size: 14px; font-weight: 500; text-transform: uppercase; }
	.controls { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; }
	.controls label { font-size: 12px; font-weight: 500; display: flex; gap: 6px; align-items: center; }
	select { height: 25px; background: var(--off-white); color: var(--marine-light); border: 0; border-radius: 4px; font: 500 12px var(--roboto); }
	.warning { margin: 4px 20px; padding: 6px 10px; background: var(--off-white); color: var(--marine); font-size: 13px; display: inline-block; }
	svg { display: block; overflow: visible; }
	.grid { stroke: var(--grey-3); }
	.tick { font: 11px var(--roboto); fill: var(--off-white); }
	.axis-label { font: 12px var(--roboto); fill: var(--off-white); }
	.line { fill: none; stroke-width: 3; }
	.hover-line { stroke: var(--off-white); stroke-dasharray: 3 3; }
	.tip { fill: var(--ink); opacity: .92; }
	.tip-t { font: 12px var(--roboto); fill: var(--off-white); }
	.overlay { fill: transparent; }
	@media (max-width: 767px) {
		.trend { padding-bottom: 90px; }
		.title { padding: 6px 14px 4px; }
		select { height: 44px; }
	}
</style>
