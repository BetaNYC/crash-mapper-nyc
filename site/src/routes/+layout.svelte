<script>
	// NYS Design System tokens (@nysds/styles 1.24.0, tokens only: no element styles, no web
	// components), bundled with the site rather than loaded from a CDN, as on BikeStat and the POPS
	// site (BetaNYC/pops-map code/nysds.py). Not used, by design: the Universal Navigation header and
	// footer (for official NYS sites on ny.gov only) and the State's fonts (licensed to NYS agencies
	// only). The theme is CHEKPEDS's colors (src/app.css, #100).
	import '@nysds/styles';
	import '../app.css';
	let { children } = $props();
</script>

{@render children()}
