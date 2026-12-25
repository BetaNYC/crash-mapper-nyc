<script>
	// #107: one field to type and pick an area (WAI-ARIA editable combobox with list autocomplete),
	// replacing #66's search box + select. Not <datalist>: it filters by its own substring rule (not
	// listMatches), can't show the picked label while keeping the id, and gives no
	// aria-activedescendant control. The list sits in the page flow, so the phone sheet never clips it.
	import { tick } from 'svelte';
	import { areaOptions, areaText, countText, moveIndex } from './combo.js';

	/** @type {{ geo: string, areas: { id: string, label: string }[], value: string, label: string,
	 *   placeholder: string, onpick: (id: string) => void, adds?: boolean }} */
	// adds (#126): each pick is added somewhere else (the chart pages' two areas), so the field empties and there is no "All".
	let { geo, areas, value, label, placeholder, onpick, adds = false } = $props();
	const uid = `area-combo-${Math.random().toString(36).slice(2, 8)}`;

	// The field shows the picked area until you type; a new pick (map, URL, chips) or type resets it.
	let text = $derived(areaText(areas, value));
	let typed = $state(false);
	let open = $state(false);
	let active = $state(-1);
	// Before typing, the whole list (the field holds the picked name, not a search).
	let options = $derived(areaOptions(geo, areas, typed ? text : '').filter((o) => !adds || o.id));
	let hits = $derived(options.filter((o) => o.id !== ''));
	/** @type {HTMLUListElement | undefined} */
	let list = $state();
	/** @type {HTMLInputElement | undefined} */
	let input = $state();

	function pick(o) {
		open = false; typed = false; active = -1;
		text = o.id && !adds ? o.label : '';
		if (String(o.id) !== String(value ?? '')) onpick(String(o.id));
		// focus stays here after Enter or a list click: select the new name so typing replaces it
		tick().then(() => { if (document.activeElement === input) input.select(); });
	}
	// Leaving the field: an empty field un-picks; anything else half-typed goes back to the pick.
	function settle() {
		open = false; active = -1;
		if (!text.trim() && value) pick({ id: '', label: 'All' });
		else { typed = false; text = areaText(areas, value); }
	}
	// Escape: close and put back the picked area's name; never un-picks.
	function restore() {
		open = false; typed = false; active = -1;
		text = areaText(areas, value);
	}
	// Typing replaces the picked name instead of adding to it. Again on click: the mouseup that
	// follows focus can drop the selection.
	const selectAll = (e) => e.currentTarget.select();
	function oninput() {
		typed = true; open = true;
		active = text.trim() && hits.length ? 0 : -1;
	}
	async function onkeydown(e) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const wasOpen = open;
			open = true;
			// the first arrow before typing lands on the picked area, not on "All"
			const cur = active < 0 && !typed ? options.findIndex((o) => o.id && String(o.id) === String(value ?? '')) : -1;
			if (cur >= 0) active = cur;
			else if (wasOpen || !e.altKey) active = moveIndex(active, e.key, options.length);
			await tick(); // a list that was closed is drawn only now
			list?.children[active]?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter') {
			if (open && active >= 0) { e.preventDefault(); pick(options[active]); }
			else if (!text.trim() && value) { e.preventDefault(); pick({ id: '', label: 'All' }); }
		} else if (e.key === 'Escape' && open) {
			e.preventDefault(); e.stopPropagation(); restore();
		}
	}
</script>

<label class="pick" for={uid}>{label}</label>
<input bind:this={input} id={uid} type="text" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${uid}-list`}
	aria-activedescendant={open && active >= 0 ? `${uid}-${active}` : undefined}
	bind:value={text} {placeholder} autocomplete="off" spellcheck="false"
	{oninput} {onkeydown} onblur={settle} onfocus={selectAll}
	onclick={(e) => { open = true; if (!typed) selectAll(e); }} />
<!-- always in the page, so screen readers hear each change; empty when not typing -->
<p class="count" aria-live="polite">{open && typed && text.trim() ? countText(hits.length, areas.length) : ''}</p>
{#if open}
	<!-- mousedown on the list (its scrollbar too) would blur the field and close it -->
	<ul id={`${uid}-list`} role="listbox" aria-label={label} bind:this={list} onmousedown={(e) => e.preventDefault()}>
		{#each options as o, i}
			<!-- Keys live on the input (aria-activedescendant), as the combobox pattern says. -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li id={`${uid}-${i}`} role="option" aria-selected={i === active} class:on={String(o.id) === String(value ?? '')}
				onclick={() => pick(o)}>{o.label}</li>
		{/each}
	</ul>
{:else}
	<ul id={`${uid}-list`} role="listbox" aria-label={label} hidden></ul>
{/if}

<style>
	.pick { display: block; font-size: 12px; font-weight: 500; margin: 10px 10px 0 0; }
	input { display: block; width: calc(100% - 10px); box-sizing: border-box; height: 25px; margin-top: 4px; border: 0; border-radius: 4px;
		background: var(--off-white); color: var(--marine); font: 500 12px var(--roboto); padding: 0 6px; }
	.count { font-size: 12px; margin: 4px 10px 0 0; opacity: .9; }
	/* not display:none: a live region hidden from the a11y tree may miss its first announcement */
	.count:empty { margin: 0; }
	ul { list-style: none; margin: 4px 10px 0 0; padding: 2px 0; max-height: 220px; overflow-y: auto; border-radius: 4px;
		background: var(--off-white); color: var(--marine-light); font: 500 12px var(--roboto); }
	li { padding: 5px 8px; cursor: pointer; line-height: 1.3; }
	li.on { font-weight: 700; color: var(--marine); }
	li:hover, li[aria-selected='true'] { background: var(--yellow-orange); color: var(--marine); }
	/* phones: 44px targets, as the rest of the panel; 16px text so iOS does not zoom */
	:global(.phone) input { height: 44px; font-size: 16px; }
	:global(.phone) li { padding: 12px 8px; font-size: 14px; }
</style>
