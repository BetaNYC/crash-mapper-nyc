<script module>
	// Shared: the buttons and the cards are two copies of this component.
	let sort = $state({ by: 'rank' }); // rank | name
	let last = ''; // the area whose list was open, so going back returns to its card
</script>

<script>
	// Rank view (nyc-crash-mapper-chart-view components/RankCards, common/reduxSelectorsRankedList.js):
	// every area of the chosen boundary type, ranked by injuries then fatalities over the 24 months
	// before the newest month in the data, with a sparkline. Click a card to select it for
	// Trend and Compare.
	// #123: each card names the area's worst intersection, and a picked area shows its top 20
	// intersections instead of the cards (pipeline/pick_intersections.py, steps 5 and 6).
	// #124: a drawn area shows its top 20 too, above the cards (step 7).
	import { untrack } from 'svelte';
	import { asset } from '$app/paths';
	import { scaleLinear, line, max, format } from 'd3';
	import { ABOUT } from '../state/place.js';
	import { ixWords, monthYear } from '../ixlist.js';
	import { ix } from '../ixstate.svelte.js';
	import { areaTitle, boardRows, ixAreaId, ixFile, loadBoardIx, modes, rowsInside } from '../boardix.js';
	import { drawn } from '../drawn.svelte.js';
	import { typeName } from './names.js';
	import { fmtMonth, addMonths, label } from './data.js';

	/** @type {{ ctx: any, c: any, slot: 'controls' | 'main' }} */
	let { ctx, c, slot } = $props();
	const fmtN = format(',');

	const TOP = 20;
	let lists = $state.raw(/** @type {any} */ (null));
	let failed = $state(false), tries = $state(0);
	const again = () => tries++;
	$effect(() => {
		const f = ixFile(c.geo);
		tries;
		lists = null; failed = false;
		if (!f) return;
		let on = true;
		loadBoardIx(f).then((d) => { if (on) lists = d; }).catch(() => { if (on) failed = true; });
		return () => { on = false; };
	});
	const top = (key) => boardRows(lists, ixAreaId(c.geo, key)).slice(0, TOP);
	const title = (key) => (c.geo === 'community_board' ? areaTitle(lists, ixAreaId(c.geo, key), label(c.geo, key)) : label(c.geo, key));
	let picked = $derived(ixFile(c.geo) ? [c.primary, c.secondary].filter(Boolean) : []);
	let all = $state.raw(/** @type {any} */ (null)); // every place, for the drawn areas
	let allFailed = $state(false);
	$effect(() => {
		tries;
		if (!drawn.list.length || all) return;
		allFailed = false;
		loadBoardIx('ix_all.json').then((d) => (all = d)).catch(() => (allFailed = true));
	});
	let sections = $derived([
		...picked.map((key) => ({ id: key, title: title(key), rows: top(key), ready: !!lists, failed, cls: key === c.primary ? 'primary' : 'secondary', color: '' })),
		...ctx.drawn.map((a, i) => ({ id: `drawn ${i}`, title: a.name, rows: all && drawn.list[i] ? rowsInside(all, $state.snapshot(drawn.list[i].ring), TOP) : [],
			ready: !!all, failed: allFailed, cls: '', color: a.color }))
	]);
	let months = $derived(lists ?? all ? `${monthYear((lists ?? all).window_start)} to ${monthYear((lists ?? all).window_end)}` : '');
	const back = () => { for (const k of picked) ctx.toggle(k); };
	/** Move the keyboard and screen readers here only if the button they were on is gone, and never behind the phone's Chart Options. */
	const focusHere = (/** @type {HTMLElement} */ n) => { if (!ctx.covered && document.activeElement === document.body) n.focus({ preventScroll: true }); };
	/** A new list opens at its top. */
	const toTop = (/** @type {HTMLElement} */ n) => untrack(() => {
		if (!picked.length) return;
		last = picked[0];
		n.closest('.detailchart')?.scrollTo(0, 0);
		focusHere(n);
	});
	/** Back from a list: return to that area's card. */
	const toCard = (/** @type {HTMLElement} */ n) => untrack(() => {
		if (!last) return;
		const card = /** @type {HTMLElement | undefined} */ (n.children[shown.findIndex((e) => e.key === last)]);
		last = '';
		if (!card) { n.closest('.detailchart')?.scrollTo(0, 0); return; }
		card.scrollIntoView({ block: 'center' });
		focusHere(card);
	});
	const crashes = (n) => `${fmtN(n)} crash${n === 1 ? '' : 'es'}`;

	// lastThreeYearsSelector: end = newest month in the data (left out, it is still filling in),
	// start = two years before it.
	let end = $derived(ctx.entities.length ? ctx.entities[ctx.entities.length - 1].year_month : '');
	let start = $derived(end ? addMonths(end, -24) : '');

	/** rankedListSelector */
	let ranked = $derived.by(() => {
		if (!end) return [];
		const by = new Map();
		for (const d of ctx.entities) {
			if (d.year_month < start || d.year_month >= end) continue;
			let inj = 0, kil = 0;
			for (const k of ctx.fields) {
				const v = d[k] ?? 0;
				if (!k.includes('_by')) { if (k.includes('injured')) inj += v; if (k.includes('killed')) kil += v; }
			}
			const key = d[c.geo];
			if (!by.has(key)) by.set(key, { key, values: [], totalInjured: 0, totalKilled: 0 });
			const e = by.get(key);
			e.values.push({ year_month: d.year_month, total: inj + kil }); // each person once: the _by fields are the same people again (#147)
			e.totalInjured += inj;
			e.totalKilled += kil;
		}
		const list = [...by.values()];
		for (const e of list) { e.maxTotal = max(e.values, (v) => v.total) ?? 0; e.sortTotal = e.totalInjured + e.totalKilled / 1000; }
		list.sort((a, b) => b.totalInjured - a.totalInjured || b.totalKilled - a.totalKilled);
		list.forEach((e, i) => { e.rank = i && list[i - 1].sortTotal === e.sortTotal ? list[i - 1].rank : i + 1; });
		return list;
	});
	const num = (k) => +(String(k).match(/(\d+)$/)?.[1] ?? NaN);
	let shown = $derived(sort.by === 'rank' ? ranked : [...ranked].sort((a, b) => {
		const pa = String(a.key).replace(/\d+$/, ''), pb = String(b.key).replace(/\d+$/, '');
		return pa === pb && !isNaN(num(a.key)) ? num(a.key) - num(b.key) : String(a.key).localeCompare(String(b.key));
	}));

	const SW = 230, SH = 30, STROKE = 2;
	function spark(e) {
		const x = scaleLinear().domain([0, Math.max(1, e.values.length - 1)]).range([0, SW]);
		const y = scaleLinear().domain([0, e.maxTotal || 1]).range([SH - STROKE, STROKE]);
		return line().x((_, i) => x(i)).y((d) => y(d.total))(e.values) ?? '';
	}
</script>

{#if slot === 'controls'}
	<div class="controls">
		<!-- it scrolls, so a keyboard must reach it (#130) -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="copy" tabindex="0" role="region" aria-label="How the areas are ranked">
			{#if picked.length}
				<p>Ranked by crashes that injured or killed someone. The filters do not change this list.
					<a class="link" href="{ABOUT}#top-20" data-sveltekit-reload>How this is counted</a></p>
			{:else}
			<p>{#if c.geo !== 'intersection'}<strong>Pick an area to see its {TOP} worst intersections{months ? `, counted ${months}` : ''}.</strong>{' '}{/if}{#if ctx.drawn.length}The lists for the areas you drew come first; the filters do not change them.{' '}{/if}We calculate rank by adding up the crashes based on the settings in the "Filter by Type" menu at right. Then we sort on the
				number of injuries, then the number of fatalities, for each geographic area over the past 24 months, ending with the most
				recently completed month. To see two areas on other chart views, select them and then click Trend or Compare.</p>
			{#if c.geo === 'community_board'}
				<p>There are {ranked.length || 71} areas here: the 59 community boards, plus 12 parks and airports that belong to no board.</p>
			{/if}
			{#if c.geo === 'intersection'}
				<!-- #65 -->
				<p>Only the 500 intersections on the list are ranked, so "1 / 500" means first of those 500, not of every corner in the
					city.{#if ixWords(ix.m)}{' '}The list itself was picked from crashes {ixWords(ix.m).start} to {ixWords(ix.m).end}.{/if}
					A crash within 90 feet of two intersections on the list counts for both, as on the original Crash Mapper.</p>
			{/if}
			{/if}
		</div>
		<div class="dates-sort">
			{#if picked.length}
				<h6>{months}</h6>
				<div class="btns"><button class="back" onclick={back}><i class="sign">←</i> All {typeName(c.geo, true)}</button></div>
			{:else}
			<h6>{start ? `${fmtMonth(start)} — ${fmtMonth(end)}` : ''}</h6>
			<div class="btns"><h6>Sort by:</h6>
				<button class:active={sort.by === 'name'} aria-pressed={sort.by === 'name'} onclick={() => (sort.by = 'name')}>Name</button>
				<button class:active={sort.by === 'rank'} aria-pressed={sort.by === 'rank'} onclick={() => (sort.by = 'rank')}>Rank</button>
			</div>
			{/if}
		</div>
	</div>
{:else}
	{#each sections as s, i (s.id)}
		<section>
			<h2 tabindex="-1" {@attach i || !picked.length ? null : toTop}>{s.rows.length > 1 ? `Top ${s.rows.length} intersections in ${s.title}` : s.title}</h2>
			{#if s.failed}
				<p class="note">This area's list did not load. <button class="link" onclick={again}>Try again</button></p>
			{:else if s.ready && s.rows.length < TOP}
				<p class="note">{s.rows.length ? `Only ${s.rows.length} intersection${s.rows.length === 1 ? '' : 's'} here had` : 'No intersection here had'}
					a crash that injured or killed someone, {months}.</p>
			{/if}
			<ol class="cards">
				{#each s.rows as r, n}
					<li class="card ix {s.cls}" style:border-color={s.color || null}>
						<h6><span class="pos">{n + 1}</span> / {s.rows.length}</h6>
						<h3>{r.name}</h3>
						<p><strong>{crashes(r.crashcount)}</strong></p>
						<p>{fmtN(r.persons_injured)} injured{r.persons_injured ? `: ${modes(r, 'injured')}` : ''}</p>
						{#if r.persons_killed}<p>{fmtN(r.persons_killed)} killed: {modes(r, 'killed')}</p>{/if}
					</li>
				{/each}
			</ol>
		</section>
	{/each}
	{#if !picked.length}
	{#if sections.length}<h2 class="all">{c.geo === 'intersection' ? 'The 500 intersections' : `All ${typeName(c.geo, true)}`}</h2>{/if}
	{#if !ctx.fields.length}
		<p class="note">Select one or more crash filter types to rank them.</p>
	{:else}
	<div class="cards" {@attach toCard}>
		{#each shown as e (e.key)}
			<button class="card" class:primary={e.key === c.primary} class:secondary={e.key === c.secondary} onclick={() => ctx.toggle(e.key)}>
				<h6><span class="pos">{e.rank}</span> / {ranked.length}</h6>
				{#if c.geo === 'intersection'}
					<!-- RankCard.jsx issues 85 and 87: borough, then the street names smaller -->
					{@const [boro, ...rest] = String(label(c.geo, e.key)).split(', ')}
					<h6 class="name">{boro}<br /><small>{rest.join(', ')}</small></h6>
				{:else}
					<h6 class="name">{label(c.geo, e.key)}</h6>
				{/if}
				<p>{fmtN(e.totalInjured)} injuries, {fmtN(e.totalKilled)} fatalities</p>
				<svg viewBox="0 0 {SW} {SH}" preserveAspectRatio="none" aria-hidden="true">
					<path d={spark(e)} />
				</svg>
				{#if lists}
					{@const worst = top(e.key)[0]}
					{#if worst}<p class="worst">Worst intersection: {worst.name}, {crashes(worst.crashcount)}</p>{/if}
				{/if}
			</button>
		{/each}
	</div>
	{/if}
	{/if}
{/if}

<style>
	.controls { height: 100%; display: flex; flex-direction: column; }
	.copy { flex: 1; overflow-y: auto; padding: 6px 20px 0; }
	.copy p { margin: 0; font-size: 13.5px; line-height: 1.35; color: var(--off-white); }
	.dates-sort { height: 34px; display: flex; justify-content: space-between; align-items: center; padding: 0 20px; }
	h6 { margin: 0; font-size: 14px; font-weight: 500; color: var(--off-white); text-transform: uppercase; }
	.btns { display: flex; gap: 10px; align-items: center; }
	.btns h6 { text-transform: none; }
	.btns button { height: 20px; line-height: 20px; width: 75px; text-align: center; border: 0; border-radius: 4px; background: var(--off-white);
		color: var(--marine-light); font: 500 12px var(--roboto); cursor: pointer; }
	.btns button.active { background: var(--yellow-orange); color: var(--marine); }
	.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(max(170px, calc(25% - 10px)), 1fr)); /* 4 across, fewer when narrow (#46) */ gap: 10px; padding: 15px 20px 20px; }
	.card { display: flex; flex-direction: column; justify-content: flex-start; text-align: left; background: none; border: 2px solid var(--line); padding: 10px 10px 5px; cursor: pointer;
		font-family: var(--roboto); color: var(--off-white); height: auto; line-height: 1.3; min-width: 0; }
	.card:hover { background: var(--grey-2); }
	.card.primary { border-color: var(--area-1); }
	.card.secondary { border-color: var(--area-2); }
	.card h6 { text-transform: capitalize; font-weight: 400; }
	.pos { font-size: 22px; font-weight: 700; color: var(--off-white); }
	.name { font-size: 18px !important; line-height: 1.15; margin: 4px 0 2px !important; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.card p { margin: 0 0 6px; font-size: 12px; }
	.name small { font-size: 14px; }
	section h2, h2.all { margin: 0; outline: 0; padding: 16px 20px 0; font-size: 20px; font-weight: 500; color: var(--off-white); }
	.note { margin: 4px 0 0; padding: 0 20px; font-size: 13.5px; color: var(--off-white); }
	ol.cards { list-style: none; margin: 0; }
	.card.ix { cursor: default; }
	.card.ix:hover { background: none; }
	.card h3 { margin: 4px 0; font-size: 15px; line-height: 1.2; font-weight: 500; color: var(--off-white); overflow-wrap: anywhere; }
	.card.ix p { margin: 0 0 3px; }
	.card .worst { margin: 4px 0 2px; }
	.btns .back { width: auto; padding: 0 10px; }
	svg { width: 100%; height: 30px; display: block; }
	path { fill: none; stroke: var(--trend-line); stroke-width: 2; vector-effect: non-scaling-stroke; }
	@media (max-width: 767px) {
		.copy { padding: 6px 14px 0; max-height: 72px; flex: 0 0 auto; }
		.copy p { font-size: 12.5px; }
		.dates-sort { padding: 6px 14px 0; height: auto; flex-wrap: wrap; gap: 6px 10px; }
		.dates-sort > h6 { font-size: 13px; }
		.btns button { height: 32px; line-height: 32px; width: 60px; }
		section h2, h2.all { padding: 12px 14px 0; font-size: 18px; }
		.note { padding: 0 14px; }
		section:not(:last-child) .cards { padding-bottom: 12px; }
		.cards { padding: 12px 14px 90px; }
	}
</style>
