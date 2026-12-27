<script module>
	// Shared: the legend and the pies are two copies of this component. One vehicle type lit in every
	// pie (#127): the one pointed at, or else the one clicked (keyboard and touch).
	let light = $state({ over: '', on: '' });
	let tip = $state({ text: '', x: 0, y: 0 });
</script>

<script>
	// Vehicle view (nyc-crash-mapper-chart-view components/PieCharts, containers/PieChartSums.jsx,
	// PieChartWrapper.jsx): for Citywide, then each drawn and chosen area, injuries then
	// deaths, Period A beside Period B. A stacked bar splits them by motorist, cyclist and pedestrian
	// (its height compares the two periods); a pie per person type splits them by the vehicle type
	// held responsible (the *_by<vehicle> blame columns from the nightly job).
	import { pie, arc, format } from 'd3';
	import { asset } from '$app/paths';
	import { byType, fmtMonth, VEHICLES, label } from './data.js';

	/** @type {{ ctx: any, c: any, slot?: string }} */
	let { ctx, c, slot = 'main' } = $props();
	const fmtN = format(',');
	const PERSONS = ['motorist', 'cyclist', 'pedestrian'];
	// The bar and the totals also count NYPD's people of no stated type (#74). They get no pie:
	// NYPD's data does not say which vehicle hurt them.
	const BAR_PEOPLE = [...PERSONS, 'unknown'];
	const PERSON_COLOR = { motorist: '#D96246', cyclist: '#FF972A', pedestrian: '#FFDB65', unknown: '#BDBDBD' };
	// order of VEHICLES: bike, scooter (e-bike), motorcycle, busvan, car, suv, truck, other
	const VEHICLE_COLOR = ['#A1CA5D', '#69B883', '#89CCBC', '#7CC5DB', '#349093', '#51787C', '#4A94CA', '#898989'];
	const VEHICLE_NAME = { bike: 'Bike', scooter: 'E-Bike/Scooter', motorcycle: 'Motorcycle', busvan: 'Bus-Van', car: 'Car', suv: 'SUV', truck: 'Truck', other: 'Other' };
	// VehicleLegend.jsx
	const LEGEND = [['car', '#349093'], ['suv', '#51787C'], ['truck', '#4A94CA'], ['bus', '#7CC5DB'], ['motor', '#89CCBC'], ['e-bike', '#69B883'], ['bike', '#A1CA5D'], ['other', '#898989']];
	const LEGEND_KEY = { bus: 'busvan', motor: 'motorcycle', 'e-bike': 'scooter' }; // icon file -> VEHICLES
	const R = 50, BAR_W = 30, BAR_H = 200;

	const inRange = (rows, a, b) => rows.filter((d) => d.year_month >= a && d.year_month <= b);
	const monthsDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5));

	/** Sum one period's columns (only the chosen crash types are present). */
	function sums(rows, p) {
		const v = byType(inRange(rows, c[`${p}start`], c[`${p}end`]), ctx.fields);
		const t = {};
		for (const d of v) for (const k of ctx.fields) t[k] = (t[k] ?? 0) + (d[k] ?? 0);
		return t;
	}
	const total = (t, dmg) => BAR_PEOPLE.reduce((s, p) => s + (t[`${p}_${dmg}`] ?? 0), 0);

	// CHANGED (#86): Citywide always comes first, as on Compare; the original hid it once an area was chosen.
	let blocks = $derived([
		['Citywide', ctx.citywide],
		...ctx.drawn.map((a) => [a.name, a.rows]),
		...(c.primary ? [[label(c.geo, c.primary), ctx.primary]] : []),
		...(c.secondary ? [[label(c.geo, c.secondary), ctx.secondary]] : [])
	].map(([label, rows]) => ({ label, A: sums(rows, 'p1'), B: sums(rows, 'p2') })));

	const pieGen = pie().sort(null).value((d) => d.value);
	const arcGen = arc().innerRadius(0).outerRadius(R);
	let lit = $derived(light.over || light.on);

	// #127: the words beside the pointer, or above the finger, always inside the window.
	let tw = $state(0), th = $state(0);
	let left = $derived(Math.max(8, Math.min(innerWidth - tw - 8, tip.x + 14)));
	let above = $derived(tip.y - th - 14);
	const hide = () => (tip.text = '');
	$effect(() => { blocks; hide(); }); // new numbers: the old words would be wrong
	/** Are any crash types of this harm switched on? If not, a 0 would read as "nobody". */
	const counted = (dmg) => Object.values(c.filterType[dmg === 'killed' ? 'fatality' : 'injury']).some(Boolean);
	/** Mouse: follow the pointer. Touch: stay after the finger lifts, until the next tap or a scroll. */
	const says = (text) => ({
		onpointerdown: (e) => { e.stopPropagation(); Object.assign(tip, { text, x: e.clientX, y: e.clientY }); },
		onpointermove: (e) => { if (e.pointerType === 'mouse') Object.assign(tip, { text, x: e.clientX, y: e.clientY }); },
		onpointerleave: (e) => { if (e.pointerType === 'mouse') hide(); }
	});
</script>

{#snippet bar(t, dmg, rate)}
	{@const segs = BAR_PEOPLE.filter((p) => t[`${p}_${dmg}`] !== undefined).map((p) => [p, t[`${p}_${dmg}`]])}
	{@const tot = segs.reduce((s, [, v]) => s + v, 0)}
	{@const h = BAR_H * rate}
	<svg class="bar" width={BAR_W} height={BAR_H} aria-label="{fmtN(tot)} {dmg}">
		{#if tot}
			{#each segs as [p, v], i}
				{@const y0 = segs.slice(0, i).reduce((s, [, x]) => s + x, 0)}
				<rect x="0" y={BAR_H - h + (y0 / tot) * h} width={BAR_W} height={(v / tot) * h} fill={PERSON_COLOR[p]}
					role="img" aria-label="{fmtN(v)} {p} {dmg}"
					{...says(`${fmtN(v)} ${p} ${dmg} (${Math.round((100 * v) / tot)}%)`)} />
			{/each}
		{:else}
			<rect x="0" y="0" width={BAR_W} height={BAR_H} style:fill="var(--grey)" />
		{/if}
	</svg>
{/snippet}

{#snippet pieFor(t, p, dmg)}
	{@const data = VEHICLES.map((v) => ({ key: v, value: t[`${p}_${dmg}_by${v}`] ?? 0 }))}
	{@const tot = data.reduce((s, d) => s + d.value, 0)}
	<div class="pie">
		{#if lit}{@const v = data.find((d) => d.key === lit).value}
			<div class="total" style:background={PERSON_COLOR[p]}>{fmtN(Math.round(v))}{tot ? ` (${Math.round((100 * v) / tot)}%)` : ''}</div>
		{:else}<div class="total" style:background={PERSON_COLOR[p]}>{fmtN(Math.round(tot))}</div>{/if}
		<svg class="piesvg" width={R * 2} height={R * 2} viewBox="0 0 {R * 2} {R * 2}" aria-label="{p} {dmg} by vehicle type">
			<g transform="translate({R},{R})">
				{#if tot}
					{#each pieGen(data) as a, i}
						<path d={arcGen(a)} fill={VEHICLE_COLOR[i]} class:dim={lit && lit !== a.data.key} role="img" aria-label="{VEHICLE_NAME[a.data.key]}: {Math.round(a.data.value)}"
							{...says(`${fmtN(Math.round(a.data.value))} ${p} ${dmg} by ${VEHICLE_NAME[a.data.key]} (${Math.round((100 * a.data.value) / tot)}%)`)} />
					{/each}
				{:else}
					<circle r={R} style:fill="var(--grey)" style:stroke="var(--line)" />
				{/if}
			</g>
		</svg>
		<div class="person-icon" style:background={PERSON_COLOR[p]}><img src={asset(`/img/icons/${p}.png`)} alt={p} /></div>
	</div>
{/snippet}

{#if slot === 'legend'}
	<!-- #127: point at a vehicle, or click it, to light it in every pie and put its number under each -->
	<div class="vlegend" role="group" aria-label="Vehicle types. Pick one to see its number under every pie.">
		{#each LEGEND as [v, col]}
			{@const key = LEGEND_KEY[v] ?? v}
			<button class="vicon" class:other={v === 'other'} class:dim={lit && lit !== key} style:background={col} title={VEHICLE_NAME[key]} aria-label={VEHICLE_NAME[key]}
				aria-pressed={light.on === key} onclick={() => { light.on = light.on === key ? '' : key; hide(); }}
				onpointerenter={(e) => { if (e.pointerType === 'mouse') light.over = key; }} onpointerleave={() => (light.over = '')}>
				{#if v === 'other'}Other{:else}<img src={asset(`/img/icons/${v}.svg`)} alt="" />{/if}</button>
		{/each}
	</div>
{:else}
	<!-- it scrolls, so a keyboard must reach it (#130) -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="vehicle" tabindex="0" role="region" aria-label="People hurt, by vehicle type" onpointerdown={hide} onscroll={hide}>
		<div class="row">
			{#each [['p1', 'Period A'], ['p2', 'Period B']] as [p, label]}
				<div class="head">
					<h5>{fmtMonth(c[`${p}start`])} – {fmtMonth(c[`${p}end`])}</h5>
					<h6>{label} &nbsp;<span>({monthsDiff(c[`${p}start`], c[`${p}end`]) + 1} {monthsDiff(c[`${p}start`], c[`${p}end`]) > 0 ? 'months' : 'month'})</span></h6>
				</div>
			{/each}
		</div>
		{#each blocks as b}
			<h6 class="title">{b.label}</h6>
			{#each [['injured', 'Injuries'], ['killed', 'Deaths']] as [dmg, word]}
				{@const max = Math.max(total(b.A, dmg), total(b.B, dmg)) || 1}
				{#if !counted(dmg)}<div class="sums"><h6>{word}</h6><span class="off">Not counted: turned off under Filter by Crash Type</span></div>{:else}
				<!-- one cell per period, so phones can stack Period A over Period B (#30) -->
				<div class="row">
					{#each ['A', 'B'] as P}
						<div class="cell">
							<div class="sums"><h6>{word}</h6><h5>( {fmtN(total(b[P], dmg))} )</h5>{#if b[P][`unknown_${dmg}`]}<h6>{fmtN(b[P][`unknown_${dmg}`])} unknown</h6>{/if}<span class="ptag">Period {P}</span></div>
							<div class="wrapper">
								{@render bar(b[P], dmg, total(b[P], dmg) / max)}
								{#each ['motorist', 'cyclist', 'pedestrian'] as person}{@render pieFor(b[P], person, dmg)}{/each}
							</div>
						</div>
					{/each}
				</div>
				{/if}
			{/each}
		{/each}
		{#if c.filterType.injury.unknown || c.filterType.fatality.unknown}
			<p class="note">Unknown: people NYPD did not list as a pedestrian, cyclist or motorist. They are in the totals and the grey part of each bar, but not in the pies, because the data does not say which vehicle hurt them.</p>
		{/if}
		{#if tip.text}<div class="tip" role="status" bind:clientWidth={tw} bind:clientHeight={th} style:left="{left}px" style:top="{above < 8 ? tip.y + 18 : above}px">{tip.text}</div>{/if}
	</div>
{/if}

<style>
	.vehicle { height: 100%; overflow-y: auto; padding: 10px 20px 30px; position: relative; }
	.row { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
	.head h5 { margin: 0; font-size: 20px; font-weight: 400; }
	.head h6 { margin: 2px 0 6px; font-size: 14px; font-weight: 500; text-transform: uppercase; }
	.head span { text-transform: none; font-weight: 400; }
	.title { margin: 26px 0 6px; font-size: 16px; font-weight: 500; text-transform: uppercase; }
	.sums { display: flex; align-items: baseline; gap: 10px; text-transform: uppercase; margin-top: 6px; }
	.sums h6 { margin: 0; font-size: 11px; font-weight: 500; }
	.sums h5 { margin: 0; font-size: 16px; font-weight: 400; color: var(--off-white); }
	.off { font-size: 13px; text-transform: none; }
	.wrapper { display: flex; align-items: flex-end; gap: 30px; margin: 12px 0 26px; min-width: 0; }
	.bar { flex: 0 0 auto; }
	.pie { display: flex; flex-direction: column-reverse; align-items: center; width: 110px; flex: 0 1 110px; min-width: 0; }
	.total { width: 100%; text-align: center; color: var(--ink); font-size: 13px; margin-top: 5px; border-radius: 2px; }
	.person-icon { width: 35px; height: 35px; padding: 5px; border-radius: 50%; margin-bottom: 6px; display: flex; justify-content: center; align-items: center; }
	.person-icon img { height: 100%; }
	path { stroke: var(--grey); stroke-width: .5; }
	.dim { opacity: .2; }
	.tip { position: fixed; z-index: 5; max-width: calc(100vw - 16px); pointer-events: none; background: var(--ink); color: var(--off-white); border: 1px solid var(--line); padding: 5px 9px; font-size: 13px; border-radius: 3px; }
	.vlegend { display: flex; gap: 10px; align-items: center; }
	.vicon { width: 30px; height: 30px; padding: 0; cursor: pointer; border-radius: 50%; border: 1px solid var(--line); display: flex; align-items: center; justify-content: center; }
	.vicon img { width: 23px; }
	.vicon[aria-pressed='true'] { outline: 3px solid var(--off-white); outline-offset: 1px; }
	.vicon.dim { opacity: .45; }
	.vicon.other { color: var(--ink); font: 400 10px var(--roboto); }
	.cell { min-width: 0; }
	.ptag { display: none; }
	.piesvg { width: 100%; max-width: 100px; height: auto; }
	@media (max-width: 767px) {
		.vehicle { padding: 10px 14px 90px; }
		.row { grid-template-columns: minmax(0, 1fr); gap: 0; }
		.head h5 { font-size: 17px; }
		.ptag { display: inline; margin-left: auto; font-size: 11px; font-weight: 500; opacity: .85; }
		.wrapper { gap: 12px; margin: 8px 0 18px; }
		.vlegend { gap: 6px; flex-wrap: wrap; }
		.vicon { width: 36px; height: 36px; }
	}
	.note { font-size: 12px; opacity: .85; max-width: 60ch; margin: 0 0 20px; }
</style>
