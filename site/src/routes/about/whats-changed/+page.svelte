<script>
	// The change log, made from WHATS-CHANGED.md at the top of the repo by `npm run whats-changed` (scripts/whats_changed.py, an
	// exact copy from BetaNYC's workspace). Edit the .md, never the .html: the check on a pull request fails when they differ.
	// The page's own small script (the filter) runs as the page is read: every link to this page is a full page load.
	import AboutShell from '#lib/ui/AboutShell.svelte';
	import log from '#lib/whats-changed.html?raw';
	let { data } = $props();

	// "On this page": the months, each to its newest change
	const TOC = [...new Map([...log.matchAll(/<article class="wc-entry" id="([^"]+)"[\s\S]*?<time [^>]*>(\w+) \d+, (\d+)</g)].reverse().map(([, id, month, year]) => [`${month} ${year}`, id]))].reverse().map(([month, id]) => [id, month]);
</script>

<AboutShell title="What's changed" meta={data.meta} under toc={TOC}>
	<!-- our own file: the script that makes it escapes every value -->
	{@html log}
</AboutShell>

<style>
	/* the look of the About pages (#155) for the log's own parts */
	:global(.wc-entry) { border-top: 1px solid var(--line); padding-top: 24px; margin-top: 24px; }
	:global(.wc-entry[hidden]) { display: none; }
	:global(.text .wc-entry h2) { margin: 0 0 6px; padding: 0; border: 0; font-size: 20px; text-transform: none; }
	:global(.text .wc-meta) { margin: 0 0 6px; }
	:global(.wc-tag) { display: inline-block; margin-right: 6px; padding: 0 8px; border: 1px solid var(--off-white); border-radius: 4px; font-size: 14px; }
	:global(.wc-tag-correction) { border: 2px solid var(--yellow-orange); color: var(--yellow-orange); font-weight: 700; }
	:global(.wc-old-numbers) { margin: 0 0 16px; padding: 12px 16px; border-left: 4px solid var(--yellow-orange); background: var(--grey-2); }
	:global(.text .wc-old-numbers p) { margin: 0; }
	:global(.wc-permalink a) { display: inline-flex; align-items: center; min-height: 44px; }
	:global(.whats-changed fieldset) { margin: 24px 0 8px; padding: 4px 16px 8px; border: 1px solid var(--line); border-radius: 4px; }
	:global(.whats-changed legend) { padding: 0 4px; font-weight: 700; }
	:global(.wc-option) { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; margin-right: 20px; cursor: pointer; }
	:global(.wc-option input) { width: 20px; height: 20px; margin: 0; accent-color: var(--yellow-orange); }
	:global(.wc-visually-hidden) { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
