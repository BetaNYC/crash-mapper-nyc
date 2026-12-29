<script>
	// "Filter by Date Ranges": the two period brushes (nyc-crash-mapper-chart-view
	// src/components/TimeLineD3.js). Period A is the recent one (p1), Period B the earlier one (p2).
	// The axis spans whatever months the data holds, so more history shows up here on its own.
	// Drag a period to move it; drag either edge to resize it. Ranges snap to whole months.
	import { monthsBetween } from './data.js';

	/** @type {{ minMonth: string, maxMonth: string, c: any, onchange: () => void, one?: boolean }} */
	// one: Trend has a single set of dates (#125), and so has Compare for two areas (#156); Period B stays in the link.
	let { minMonth, maxMonth, c, onchange, one = false } = $props();

	let width = $state(900);
	const H = 40; // brush band height, as TimeLineD3 (80 - margins)
	let months = $derived(minMonth && maxMonth ? monthsBetween(minMonth, maxMonth) : []);
	// one extra slot so an end month can sit on the right edge
	let step = $derived(months.length ? width / months.length : 1);
	const idx = (ym) => Math.max(0, months.indexOf(ym) === -1 ? (ym < minMonth ? 0 : months.length) : months.indexOf(ym));
	const at = (i) => months[Math.max(0, Math.min(months.length - 1, i))];

	/** @type {null | { p: 'p1' | 'p2', mode: 'move' | 'start' | 'end', x0: number, s0: number, e0: number }} */
	let drag = null;
	let svgEl;

	function down(e, p, mode) {
		e.preventDefault();
		e.stopPropagation();
		drag = { p, mode, x0: e.clientX, s0: idx(c[`${p}start`]), e0: idx(c[`${p}end`]) };
		svgEl.setPointerCapture(e.pointerId);
	}
	function move(e) {
		if (!drag) return;
		const d = Math.round((e.clientX - drag.x0) / step);
		let s = drag.s0, en = drag.e0;
		if (drag.mode === 'move') {
			const len = en - s;
			s = Math.max(0, Math.min(months.length - 1 - len, s + d));
			en = s + len;
		} else if (drag.mode === 'start') s = Math.max(0, Math.min(en - 1, s + d));
		else en = Math.min(months.length - 1, Math.max(s + 1, en + d));
		c[`${drag.p}start`] = at(s);
		c[`${drag.p}end`] = at(en);
	}
	function up() {
		if (drag) onchange();
		drag = null;
	}
	// Narrow screens (phones, #30): label every second or third year so the years never overlap,
	// shorten "Period A" to "A" on a brush too small for the word, and widen the drag handles.
	let every = $derived(Math.max(1, Math.ceil(34 / (step * 12))));
	// the first month gets a label only when it has room before the first January
	let years = $derived(months.map((m, i) => [m, i]).filter(([m]) => (m.endsWith('-01') && +m.slice(0, 4) % every === 0)
		|| (m === minMonth && !m.endsWith('-01') && months.findIndex((x) => x.endsWith('-01')) * step >= 34)));
	let hw = $derived(width < 600 ? 16 : 8);
</script>

<div class="timeline">
	<h6 class="title">Filter by Date Ranges</h6>
	<div class="wrap" bind:clientWidth={width}>
		{#if months.length}
			<svg bind:this={svgEl} width={width} height={H + 22} role="group" aria-label={one ? 'Date range' : 'Period A and Period B date ranges'}
				onpointermove={move} onpointerup={up} onpointercancel={up}>
				<rect class="bg" x="0" y="0" width={width} height={H} />
				{#each months as m, i}
					<line class="tick" class:year={m.endsWith('-01')} x1={i * step} x2={i * step} y1="0" y2={H} />
				{/each}
				{#each years as [m, i]}
					<text class="axis" x={i * step + 2} y={H + 15}>{m.slice(0, 4)}</text>
				{/each}
				{#each one ? [['p1', 'Dates']] : [['p2', 'Period B'], ['p1', 'Period A']] as [p, label]}
					{@const s = idx(c[`${p}start`])}
					{@const en = idx(c[`${p}end`])}
					{@const x = s * step}
					{@const w = Math.max(step, (en - s) * step)}
					<g class="brush">
						<rect class="sel" {x} y="0" width={w} height={H} role="slider" tabindex="0" aria-label={label}
							aria-valuetext="{c[`${p}start`]} to {c[`${p}end`]}" onpointerdown={(e) => down(e, p, 'move')} />
						<text class="label" x={x + w / 2} y={H / 2 + 5}>{w < (one ? 45 : 80) ? (one ? '' : label.slice(-1)) : label}</text>
						<rect class="handle" x={x - hw / 2} y="0" width={hw} height={H} onpointerdown={(e) => down(e, p, 'start')} role="presentation" />
						<rect class="handle" x={x + w - hw / 2} y="0" width={hw} height={H} onpointerdown={(e) => down(e, p, 'end')} role="presentation" />
					</g>
				{/each}
			</svg>
		{/if}
	</div>
</div>

<style>
	.timeline { height: 100%; padding: 0 20px; }
	.title { text-transform: uppercase; padding: 10px 0; margin: 0; font-size: 14px; font-weight: 500; }
	.wrap { width: 100%; }
	svg { display: block; touch-action: none; user-select: none; }
	.bg { fill: var(--off-white); }
	.tick { stroke: var(--ink); stroke-opacity: .2; shape-rendering: crispEdges; }
	.tick.year { stroke-opacity: .6; }
	.axis { font: 11px var(--roboto); fill: var(--off-white); }
	/* the picked months: gold, as a button that is on */
	.sel { fill: var(--yellow-orange); stroke: var(--marine); cursor: grab; }
	.label { font: bold 13px var(--roboto); fill: var(--marine); text-transform: uppercase; text-anchor: middle; pointer-events: none; }
	.handle { fill: transparent; cursor: ew-resize; }
</style>
