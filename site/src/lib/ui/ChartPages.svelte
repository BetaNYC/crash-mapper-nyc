<script>
	// The chart pages (Trend, Vehicle, Compare, Rank), loaded with d3 when one is first opened. The same pages on phones
	// and desktops (#30): on a phone, Chart Options is a slide-up sheet like Map Options, so a shared chart link opens
	// the same chart and areas anywhere.
	import ChartView from '../chart/ChartView.svelte';
	import Compare from '../chart/Compare.svelte';
	import Rank from '../chart/Rank.svelte';
	import Trend from '../chart/Trend.svelte';
	import Vehicle from '../chart/Vehicle.svelte';

	/** @type {{ m: any, logo: string, views: string[][], openModal: (t: string) => void, onhelp: () => void }} */
	let { m, logo, views, openModal, onhelp } = $props();
	const s = $derived(m.s), c = $derived(m.s.c);
</script>

<ChartView {c} minMonth={s.minMonth} maxMonth={s.maxMonth} phone={s.phone} {logo} {views} go={m.go} {openModal} onstate={m.writeLink}
	onmenu={() => (s.menuOpen = true)} ondraw={m.drawForChart}>
	{#snippet chart(ctx)}
		{#if c.view === 'rank'}
			<Rank {ctx} {c} slot={ctx.slot} {onhelp} />
		{:else if ctx.slot === 'main' && c.view === 'trend'}
			<Trend {ctx} {c} onstate={m.writeLink} />
		{:else if c.view === 'compare' && ctx.slot !== 'controls'}
			<Compare {ctx} {c} slot={ctx.slot} />
		{:else if c.view === 'vehicle' && ctx.slot !== 'controls'}
			<Vehicle {ctx} {c} slot={ctx.slot} />
		{/if}
	{/snippet}
</ChartView>
