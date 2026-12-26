// BetaNYC's NYSDS approach with CHEKPEDS's colors (#100): tokens bundled, fonts loaded, focus ring,
// text contrast, no State branding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageSource } from './sample.mjs';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync('src/app.css', 'utf8');
const html = readFileSync('src/app.html', 'utf8');
const layout = readFileSync('src/routes/+layout.svelte', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const token = (name) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
const lum = (hex) => {
	const [r, g, b] = hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('@nysds/styles 1.24.0, bundled, tokens only; app.css after it', () => {
	assert.equal(pkg.dependencies['@nysds/styles'] ?? pkg.devDependencies?.['@nysds/styles'], '1.24.0');
	assert.ok(layout.indexOf("import '@nysds/styles';") < layout.indexOf("import '../app.css';"));
	assert.doesNotMatch(layout, /@nysds\/styles\/full/);
});

test('no NYSDS from a CDN, no State fonts, header, footer or logo', () => {
	const files = [];
	const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
	walk('src');
	for (const f of [...files, 'src/app.html']) {
		const t = readFileSync(f, 'utf8');
		assert.doesNotMatch(t, /(unpkg|jsdelivr|cdnjs)[^"']*nysds/i, f);
		assert.doesNotMatch(t, /nys-unav|nys-globalheader|nys-globalfooter|<nys-/i, f);
		assert.doesNotMatch(t, /Proxima Nova|D-DIN|Oswald/i, f);
		assert.doesNotMatch(t, /ny\.gov\/[^"']*logo|nys-logo/i, f);
	}
});

test('fonts: Roboto and Poppins are loaded, and every NYSDS font token points at them', () => {
	assert.match(html, /fonts\.googleapis\.com\/css2\?family=Poppins[^"]*family=Roboto/);
	for (const t of ['sans', 'ui', 'body', 'heading', 'display', 'agency', 'alt']) {
		assert.match(css, new RegExp(`--nys-font-family-${t}: var\\(--(roboto|poppins)\\)`), t);
	}
});

test('CHEKPEDS colors are the theme', () => {
	assert.equal(token('nys-color-theme'), '#105b63');
	assert.equal(token('marine'), '#105b63');
	assert.equal(token('off-white'), '#fffad5');
	assert.equal(token('yellow-orange'), '#fecc5c'); // the crash scale is data; #110 made fatality a brighter red
	assert.equal(token('orange-red'), '#e31a1c');
});

test('text contrast: WCAG 2.2 AA (4.5:1) for the four fixed pairs', () => {
	const pairs = [
		['marine-light', '#fffad5', 'filter button text on off-white'],
		['marine-light', '#ffffff', 'links and menu text on white'],
		['title', '#fafafa', 'phone title and drawer items'],
		['hint', '#fafafa', 'drawer hints'],
		['marine', '#ffffff', 'map note on its white backing'],
		['off-white', '#3d3d3d', 'panel text on grey']
	];
	for (const [t, bg, what] of pairs) {
		const c = contrast(token(t), bg);
		assert.ok(c >= 4.5, `${what}: ${token(t)} on ${bg} is ${c.toFixed(2)}:1`);
	}
});

test('focus: a 3px ring, with a light gap so it shows on the dark panels too', () => {
	assert.match(css, /:focus-visible \{ outline: 3px solid var\(--nys-color-focus\)/);
	assert.match(css, /box-shadow: 0 0 0 2px var\(--off-white\)/);
	assert.ok(contrast(token('nys-color-focus'), '#ffffff') >= 3);
	assert.ok(contrast(token('off-white'), '#3d3d3d') >= 3);
});

test('head: description and social tags; visits counted with BetaNYC\'s script, host and path only', () => {
	assert.match(html, /<meta name="description" content="[^"]{40,}"/);
	assert.match(html, /property="og:url" content="https:\/\/betanyc\.github\.io\/crash-mapper-nyc\/"/);
	assert.match(html, /src="%sveltekit\.assets%\/js\/betanyc-count\.js"/);
	assert.doesNotMatch(html, /gc\.zgo\.at\/count\.js/);
	const js = readFileSync('static/js/betanyc-count.js', 'utf8');
	assert.match(js, /never the \?query or the #hash/);
});

test('links on the dark phone cards are readable (4.5:1), not the browser blue', () => {
	const page = pageSource();
	const rule = page.match(/\.crash-card a \{ color: var\(--([\w-]+)\)/);
	assert.ok(rule, 'a .crash-card a color rule');
	// the card is --ui-grey: #3d3d3d at 94% over the map
	assert.ok(contrast(token(rule[1]), '#3d3d3d') >= 4.5, `${rule[1]} on the card`);
});
