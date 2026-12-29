<script>
	// Phone: what was tapped, in a card along the bottom. A desktop shows the same in a popup (popups.js).
	import { ix } from '../ixstate.svelte.js';
	import { ringCard } from '../boardix.js';
	import * as IJ from '../injuries.js';
	import * as P from '../parking.js';
	import * as SM from '../summons.js';
	import * as ST from '../stations.js';

	/** @type {{ m: any }} */
	let { m } = $props();
	const s = $derived(m.s);
	const n = (v) => (v ?? 0).toLocaleString();
</script>

{#if s.card?.kind === 'pk'}
	{@const r = s.card.r}
	<section class="crash-card" aria-label="Illegal parking reports">
		<div class="ph"><h6>Illegal parking reports to 311</h6>
			<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
		<p class="sub">{n(r.n)} report{r.n === 1 ? '' : 's'} at this spot, {P.monthSpan(r.first, r.last)}</p>
		<dl>
			{#if r.addr}<dt>Address given</dt><dd>{r.addr}</dd>{/if}
			{#each String(r.types ?? '').split('; ') as t}
				{@const i = t.lastIndexOf(': ')}<dt>{t.slice(0, i)}</dt><dd>{t.slice(i + 2)}</dd>
			{/each}
		</dl>
		<p class="sub">A report to 311 is not a proven violation. Source: NYC 311 via NYC Open Data, modified by BetaNYC.</p>
	</section>
{:else if s.card?.kind === 'sm'}
	{@const c = SM.card(s.card.r)}
	<section class="crash-card" aria-label="Traffic summonses">
		<div class="ph"><h6>{c.title}</h6>
			<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
		<p class="sub">{c.line}</p>
		<h6 class="card-h">By vehicle type</h6>
		<ul class="card-list">{#each c.cats as x}<li>{x}</li>{/each}</ul>
		<h6 class="card-h">Top violation codes</h6>
		<ul class="card-list">{#each c.codes as x}<li>{x}</li>{/each}</ul>
		{#if c.more}<p class="sub">and {c.more} more code{c.more === 1 ? '' : 's'}</p>{/if}
		<p class="sub">{c.notes.join(' ')} Source: NYPD via NYC Open Data, modified by BetaNYC. {SM.WORDS_NOTE}</p>
	</section>
{:else if s.card?.kind === 'ij'}
	{@const c = IJ.card(s.card.r)}
	<section class="crash-card" aria-label={c.title}>
		<div class="ph"><h6>{c.title}</h6>
			<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
		<p class="sub">{c.line}</p>
		<h6 class="card-h">By person type</h6>
		<ul class="card-list">{#each c.rows as x}<li>{x}</li>{/each}</ul>
		<p class="sub">{c.notes.join(' ')} {c.source}</p>
	</section>
{:else if s.card?.kind === 'sh'}
	<section class="crash-card" aria-label="NYPD station house">
		<div class="ph"><h6>{ST.title(s.card.r)}</h6>
			<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
		<p class="sub">{s.card.r.address}{s.card.r.borough ? `, ${s.card.r.borough}` : ''}</p>
		<p class="sub">Source: <a href={ST.safeUrl(s.card.r.source_url)} target="_blank" rel="noopener">NYPD's precincts page</a>, read {s.card.r.checked}; placed on the map by BetaNYC.</p>
	</section>
{:else if s.card?.kind === 'bix'}
	{@const c = ringCard(s.card.r, ix.m)}
	{@const g = s.card.groups}
	<section class="crash-card" aria-label="Top intersection in this board">
		<div class="ph"><h6>{c.title}</h6>
			<button class="iconbtn light" aria-label="Close" onclick={() => (s.card = null)}>✕</button></div>
		<ul class="card-list">{#each c.lines as x}<li>{x}</li>{/each}</ul>
		<p class="sub">{c.note}</p>
		{#if g}<p class="sub"><button class="link" onclick={() => { s.crash = g; s.card = null; }}>Show the crashes for the dates picked</button></p>{/if}
	</section>
{:else if s.crash}
	<section class="crash-card" aria-label="Crash details">
		{#each s.crash as c, i}
			<div class="ph">
				<h6>{[c.on_street_name, c.cross_street_name].filter(Boolean).join(' & ') || 'Unknown street'}</h6>
				{#if i === 0}<button class="iconbtn light" aria-label="Close" onclick={() => (s.crash = null)}>✕</button>{/if}
			</div>
			<p class="sub">{c.total_crashes} crash{c.total_crashes === 1 ? '' : 'es'} at this spot</p>
			<dl>
				<dt>Injured</dt><dd>{c.persons_injured}</dd><dt>Killed</dt><dd>{c.persons_killed}</dd>
				<dt>Pedestrians</dt><dd>{c.pedestrian_injured} inj · {c.pedestrian_killed} killed</dd>
				<dt>Cyclists</dt><dd>{c.cyclist_injured} inj · {c.cyclist_killed} killed</dd>
				<dt>Motorists</dt><dd>{c.motorist_injured} inj · {c.motorist_killed} killed</dd>
				{#if c.other_injured || c.other_killed}<dt>Unknown</dt><dd>{c.other_injured} inj · {c.other_killed} killed</dd>{/if}
			</dl>
		{/each}
	</section>
{:else if s.drawing}
	<section class="crash-card draw-help" aria-label="Drawing an area">
		<p>Tap the map to add points. Tap the first point again to finish. Drag to move the map.</p>
		<button onclick={m.cancelDrawing}>Cancel drawing</button>
	</section>
{/if}

<style>
	h6 { margin: 0; }
	.iconbtn { width: 44px; height: 44px; flex: 0 0 44px; display: grid; place-items: center; border: 0; background: transparent;
		border-radius: 6px; color: var(--marine); font-size: 22px; padding: 0; cursor: pointer; }
	.iconbtn.light { color: var(--off-white); font-size: 18px; }
	.card-h { margin: 6px 0 2px; font-size: 12px; }
	.card-list { margin: 0 0 4px; padding-left: 16px; font-size: 12px; }
	.crash-card { position: absolute; left: 10px; right: 10px; bottom: 12px; z-index: 9; max-height: 60%; overflow-y: auto; background: var(--ui-grey); border-radius: 12px; padding: 6px 6px 14px 14px; box-shadow: var(--shadow-2); }
	/* a link on the dark card (the station house source): the yellow, not the browser's blue (1.6:1) */
	.crash-card a { color: var(--yellow-orange); }
	.crash-card button.link { background: none; border: 0; padding: 0; font: inherit; color: var(--yellow-orange); text-decoration: underline; cursor: pointer; }
 /* #106 */
	.crash-card .ph:has(.iconbtn) { position: sticky; top: 0; z-index: 1; background: var(--grey); } /* the X stays while the card scrolls (#156) */
	.crash-card .ph { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.draw-help p { margin: 8px 8px 10px 0; font-size: 15px; line-height: 1.4; }
	.draw-help button { height: 44px; padding: 0 16px; border: 0; border-radius: 4px; background: var(--off-white); color: var(--marine); font: 500 14px var(--roboto); cursor: pointer; }
	.crash-card h6 { font-size: 15px; font-weight: 700; }
	.crash-card .sub { font-size: 13px; margin: 0 0 8px; opacity: .9; }
	.crash-card dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0 8px 10px 0; font-size: 14px; }
	.crash-card dt { text-transform: uppercase; font-size: 11.5px; opacity: .8; align-self: center; }
	.crash-card dd { margin: 0; font-weight: 500; }
</style>
