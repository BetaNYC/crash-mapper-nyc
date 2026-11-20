<script>
	// Trend view (nyc-crash-mapper-chart-view src/components/LineCharts/): two line charts, Period A
	// and Period B. The selected areas use the left axis, the reference (Citywide or a borough) the
	// right axis. Both charts share the same y ranges so they can be compared by eye.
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

	/** Fill months with no rows so lines don't skip over them. */
	function fill(rows, a, b) {
		const by = new Map(rows.map((d) => [d.year_month, d]));
		return monthsBetween(a, b).map((m) => by.get(m) ?? { year_month: m, count: 0 });
	}

	function series(period) {
		const a = c[`${period}start`], b = c[`${period}end`];
		const mk = (rows) => aggregate(fill(byType(inRange(rows, a, b), ctx.fields), a, b), +c.trendAggMonths);
		return { a, b, primary: c.primary ? mk(ctx.primary) : [], secondary: c.secondary ? mk(ctx.secondary) : [], reference: mk(ctx.reference) };
	}
	let A = $derived(series('p1'));
	let B = $derived(series('p2'));
	let yMax = $derived(max([...A.primary, ...A.secondary, ...B.primary, ...B.secondary], (d) => d.count) || 1);
	let y2Max = $derived(max([...A.reference, ...B.reference], (d) => d.count) || 1);
	let samestart = $derived(c.p1start.slice(5) === c.p2start.slice(5));
	const monthsDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5));

	let w = $state(800), h = $state(600);
	let chartH = $derived(Math.max(140, (h - 2 * 52 - 30) / 2));
	let hover = $state(/** @type {{ p: string, i: number } | null} */ (null));
</script>

{#snippet chartFor(p, S, title)}
	{@const iw = Math.max(100, w - M.left - M.right)}
	{@const ih = Math.max(60, chartH - M.top - M.bottom)}
	{@const x = scalePoint().domain(S.reference.map((d) => d.year_month)).range([0, iw])}
	{@const y = scaleLinear().domain([0, yMax]).nice().range([ih, 0])}
	{@const y2 = scaleLinear().domain([0, y2Max]).nice().range([ih, 0])}
	{@const ln = (yy) => line().x((d) => x(d.year_month) ?? 0).y((d) => yy(d.count)).curve(curveMonotoneX)}
	{@const step = Math.max(1, Math.ceil(S.reference.length / Math.max(2, Math.min(12, Math.floor(iw / 70)))))}
	<!-- step: at most 12 month labels, fewer when the chart is narrow (phones, #30), so they never overlap -->
	<div class="title">
		<span>
			<h6>{title}</h6>
			<h6>{fmtMonth(S.a)} — {fmtMonth(S.b)} ({monthsDiff(S.a, S.b) + 1} {monthsDiff(S.a, S.b) > 0 ? 'months' : 'month'})</h6>
		</span>
		{#if p === 'p1'}
			<span class="controls">
				<label>AGGREGATE EVERY
					<select value={String(c.trendAggMonths)} onchange={(e) => { c.trendAggMonths = +e.currentTarget.value; onstate(); }}>
						<option value="1">Month</option><option value="3">3 Months</option><option value="6">6 Months</option><option value="12">12 Months</option>
					</select>
				</label>
				<label>Benchmark or custom area
					<select value={c.reference} onchange={(e) => { c.reference = e.currentTarget.value; onstate(); }}>
						{#each Object.entries(REFERENCE_NAMES).filter(([k]) => k !== 'custom' || ctx.hasCustom) as [k, name]}<option value={k}>{name}</option>{/each}
					</select>
				</label>
			</span>
		{/if}
	</div>
	<svg width={w} height={chartH} role="img" aria-label="{title}: crashes over time">
		<g transform="translate({M.left},{M.top})">
			{#each y2.ticks(5) as t}<line class="grid" x1="0" x2={iw} y1={y2(t)} y2={y2(t)} />{/each}
			{#each y.ticks(5) as t}<text class="tick" x="-8" y={y(t) + 4} text-anchor="end">{fmtN(t)}</text>{/each}
			{#each y2.ticks(5) as t}<text class="tick" x={iw + 8} y={y2(t) + 4}>{fmtN(t)}</text>{/each}
			{#each S.reference as d, i}
				{#if i % step === 0}<text class="tick" x={x(d.year_month)} y={ih + 16} text-anchor="middle">{fmtMonth(d.year_month)}</text>{/if}
			{/each}
			{#if c.primary}<text class="axis-label" transform="rotate(-90)" x={-ih / 2} y={-46} text-anchor="middle">Crashes per {typeDisplay(c.geo)}</text>{/if}
			<text class="axis-label" transform="rotate(90)" x={ih / 2} y={-iw - 62} text-anchor="middle">Crashes {c.reference === 'citywide' ? '' : 'in '}{REFERENCE_NAMES[c.reference]}</text>
			<path class="line" d={ln(y2)(S.reference)} stroke={ctx.colors.reference} />
			{#if S.primary.length}<path class="line" d={ln(y)(S.primary)} stroke={ctx.colors.primary} />{/if}
			{#if S.secondary.length}<path class="line" d={ln(y)(S.secondary)} stroke={ctx.colors.secondary} />{/if}
			{#if hover?.p === p}
				{@const d = S.reference[hover.i]}
				{@const hx = x(d.year_month) ?? 0}
				<line class="hover-line" x1={hx} x2={hx} y1="0" y2={ih} />
				<g transform="translate({hx > iw - 220 ? hx - 215 : hx + 10}, 6)">
					<rect class="tip" width="205" height={30 + (S.primary.length ? 16 : 0) + (S.secondary.length ? 16 : 0)} rx="3" />
					<text class="tip-t" x="8" y="15">{d.len > 1 ? `${fmtMonth(d.start)} – ${fmtMonth(d.end)}` : fmtMonth(d.year_month)}</text>
					<text class="tip-t" x="8" y="29">{ctx.referenceName} total: {fmtN(d.count)}</text>
					{#if S.primary.length}<text class="tip-t" x="8" y="45">{label(c.geo, c.primary)} total: {fmtN(S.primary[hover.i]?.count ?? 0)}</text>{/if}
					{#if S.secondary.length}<text class="tip-t" x="8" y={S.primary.length ? 61 : 45}>{label(c.geo, c.secondary)} total: {fmtN(S.secondary[hover.i]?.count ?? 0)}</text>{/if}
				</g>
			{/if}
			<rect class="overlay" width={iw} height={ih} role="presentation"
				onpointermove={(e) => {
					const px = e.clientX - e.currentTarget.getBoundingClientRect().left, n = S.reference.length;
					const i = n > 1 ? Math.round((px / iw) * (n - 1)) : 0;
					hover = { p, i: Math.max(0, Math.min(n - 1, i)) };
				}}
				onpointerleave={() => (hover = null)} />
		</g>
	</svg>
{/snippet}

<div class="trend" bind:clientWidth={w} bind:clientHeight={h}>
	{@render chartFor('p1', A, 'Period A')}
	{#if !samestart}<div class="warning">It's best to select two periods starting in the same month.</div>{/if}
	{@render chartFor('p2', B, 'Period B')}
</div>

<style>
	.trend { height: 100%; overflow-y: auto; overflow-x: hidden; padding: 10px 0; }
	.title { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; padding: 6px 20px 4px; gap: 6px 10px; }
	.title h6 { margin: 0; font-size: 14px; font-weight: 500; text-transform: uppercase; }
	.controls { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; }
	.controls label { font-size: 12px; font-weight: 500; display: flex; gap: 6px; align-items: center; }
	select { height: 25px; background: var(--off-white); color: var(--marine-light); border: 0; font: 500 12px var(--roboto); }
	.warning { margin: 4px 20px; padding: 6px 10px; background: var(--off-white); color: var(--marine); font-size: 13px; display: inline-block; }
	svg { display: block; overflow: visible; }
	.grid { stroke: rgba(255, 255, 255, .15); }
	.tick { font: 11px var(--roboto); fill: #ddd; }
	.axis-label { font: 12px var(--roboto); fill: #ddd; }
	.line { fill: none; stroke-width: 3; }
	.hover-line { stroke: #ddd; stroke-dasharray: 3 3; }
	.tip { fill: #2b2b2b; opacity: .92; }
	.tip-t { font: 12px var(--roboto); fill: var(--off-white); }
	.overlay { fill: transparent; }
	@media (max-width: 767px) {
		.trend { padding-bottom: 90px; }
		.title { padding: 6px 14px 4px; }
		select { height: 36px; }
	}
</style>
