<script>
	// The map's legend (#36, #84, #99, #106): what the marks are, in sight while a layer is on. It folds away (#102).
	import * as IJ from '../injuries.js';
	import * as SM from '../summons.js';
	import * as ST from '../stations.js';

	/** @type {{ m: any, onmore: () => void }} m: crashmap.svelte.js */
	let { m, onmore } = $props();
	const s = $derived(m.s);
</script>

{#if (m.pk.on || m.sm.on || m.ij.on || s.houses.on || s.ringsOn) && s.view === 'map' && !s.panels.full && !s.panels.legend}
	<!-- #102: the legend folded (a phone starts this way): one small button brings it back -->
	<button class="pk-key-btn" aria-expanded="false" aria-controls="pk-key" onclick={() => m.setPanel('legend', true)}>
		{#if m.sm.on}<i class="sq" style:background={SM.GROUPS[0].color} aria-hidden="true"></i>{:else if m.ij.on}<i class="ijd" aria-hidden="true"></i>{:else if m.pk.on}<i aria-hidden="true"></i>{:else if s.ringsOn}<i class="ring" aria-hidden="true"></i>{/if}Legend
	</button>
{:else if (m.pk.on || m.sm.on || m.ij.on || s.houses.on || s.ringsOn) && s.view === 'map' && !s.panels.full}
	<!-- #36, #84, #99: what the marks are, in sight while a layer is on; folds away (#102) -->
	<div class="pk-key" id="pk-key" role="note" aria-label="Map layers legend">
		<button class="fold" aria-expanded="true" aria-controls="pk-key" aria-label="Fold the legend" title="Fold the legend" onclick={() => m.setPanel('legend', false)}>–</button>
		{#if m.pk.on}<strong><i aria-hidden="true"></i>Illegal parking reports (311)</strong>
			<span>Reports, not proven violations.</span>{/if}
		{#if m.sm.on}<strong><i class="sq" aria-hidden="true"></i>Traffic summonses (NYPD)</strong>
			<ul class="key-groups" aria-label="Summons colors by vehicle type">
				{#each SM.GROUPS as g}<li><i class="sq" style:background={g.color} aria-hidden="true"></i>{g.label}</li>{/each}
			</ul>
			<span>{SM.POINT_NOTE}</span>{/if}
		{#if s.ringsOn}<strong><i class="ring" aria-hidden="true"></i>Numbered rings</strong>
			<span>The top intersections here (up to 50) with the most crashes that injured or killed someone, numbered by rank. Click or tap one for its counts.</span>{/if}
		{#if s.houses.on}<strong><span class="shield" aria-hidden="true">{@html ST.shieldSVG(0.7)}</span>NYPD station houses</strong>{/if}
		{#if m.ij.on}<strong><i class="ijd" aria-hidden="true"></i>Injuries &amp; deaths (disks)</strong>
			<ul class="key-groups" aria-label="Injury and death disks by person type">
				{#each IJ.TYPES as t}
					<li><i class="ijd {t.mark}" style:background-color={IJ.INJ_COLOR} style:color={IJ.EDGE} aria-hidden="true"></i>{t.label} injured</li>
					<li><i class="ijd {t.mark}" style:background-color={IJ.KILLED_COLOR} style:color="#fff" aria-hidden="true"></i>{t.label} killed</li>
				{/each}
			</ul>
			<span>One disk per person. {#if s.tilted}In 3D the marks are hidden: click or tap a column to see who.{' '}{/if}{IJ.POINT_NOTE}</span>{/if}
		{#if [m.pk.on, m.ij.on, m.sm.on].filter(Boolean).length > 1}<span>Side by side, left to right: {[m.pk.on && 'parking', m.ij.on && 'injuries', m.sm.on && 'summonses'].filter(Boolean).join(', ')}. Tilted, all piles share one height scale, so taller means more.</span>{/if}
		<span><button onclick={() => onmore()}>More</button></span>
	</div>
{/if}

<style>
	/* #36 legend on the map */
	.pk-key { position: absolute; z-index: 4; left: 50px; top: 66px; max-width: 250px; background: var(--ui-grey); color: var(--off-white);
		border-radius: 4px; box-shadow: var(--shadow); padding: 6px 10px; font-size: 12px; display: flex; flex-direction: column; gap: 2px; }
	.pk-key strong { display: flex; align-items: center; gap: 6px; }
	.pk-key i.sq { border-radius: 0; background: var(--marine); }
	.pk-key i.ring, .pk-key-btn i.ring { background: var(--white); box-shadow: 0 0 0 2px var(--marine), 0 0 0 3px var(--off-white); }
	/* #106: like the map's numbered rings */
	.pk-key .shield { display: inline-flex; }
	.pk-key i { width: 9px; height: 9px; border-radius: 50%; background: var(--parking); box-shadow: 0 0 0 1px var(--white); }
	.pk-key button { border: 0; background: none; padding: 0; color: var(--yellow-orange); text-decoration: underline; font: inherit; cursor: pointer; }
	:global(.phone) .pk-key { left: 8px; top: 64px; max-width: calc(100% - 80px); }
	/* #102: full-screen map, folded panels */
	.pk-key { padding-right: 30px; }
	.pk-key .fold { position: absolute; top: 2px; right: 2px; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 4px; background: none;
		color: inherit; font-size: 18px; line-height: 22px; text-decoration: none; cursor: pointer; }
	.pk-key .fold:hover { background: var(--grey-3); }
	.key-groups { list-style: none; margin: 0 0 2px 15px; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 1px 8px; }
	.key-groups li { display: flex; align-items: center; gap: 5px; font-size: 11px; }
	.pk-key i.sq, .pk-key-btn i.sq { box-shadow: 0 0 0 1px var(--off-white); }
	.pk-key-btn { position: absolute; z-index: 4; left: 50px; top: 66px; min-height: 30px; display: flex; align-items: center; gap: 6px; padding: 0 10px;
		border: 0; border-radius: 4px; background: var(--ui-grey); color: var(--off-white); font: 500 12px var(--roboto); box-shadow: var(--shadow); cursor: pointer; }
	.pk-key-btn i { width: 9px; height: 9px; border-radius: 50%; background: var(--parking); box-shadow: 0 0 0 1px var(--white); }
	.pk-key-btn i.sq { border-radius: 0; }
	.pk-key i.ijd, .pk-key-btn i.ijd { width: 13px; height: 13px; flex: 0 0 auto; border-radius: 50%; background-color: var(--orange); box-shadow: 0 0 0 1px var(--ink); }
	/* the disks' marks, as on the map (piles.js onMark); `color` is the mark's ink */
	.pk-key i.dot { background-image: radial-gradient(circle, currentColor 2.5px, transparent 3px); }
	.pk-key i.stripe { background-image: linear-gradient(90deg, transparent 5px, currentColor 5px 8px, transparent 8px); }
	.pk-key i.cross { background-image: linear-gradient(currentColor, currentColor), linear-gradient(currentColor, currentColor);
		background-size: 9px 2px, 2px 9px; background-position: center; background-repeat: no-repeat; }
	:global(.phone) .pk-key { padding-right: 44px; }
	:global(.phone) .pk-key .fold { width: 40px; height: 40px; top: 0; right: 0; font-size: 22px; }
	:global(.phone) .pk-key-btn { left: 8px; top: 64px; min-height: 44px; font-size: 13px; }
</style>
