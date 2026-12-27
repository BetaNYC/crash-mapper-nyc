// One look for every page (#155): the colors and the font have their names in src/app.css and nowhere else, and every
// page has the same top bar and menu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync('src/app.css', 'utf8');
const parts = readdirSync('src', { recursive: true }).map((f) => join('src', String(f))).filter((f) => f.endsWith('.svelte')).map((f) => [f, readFileSync(f, 'utf8')]);
const style = (t) => (t.match(/<style>[\s\S]*<\/style>/)?.[0] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');

test('no page or part has a color of its own in its style', () => {
	assert.ok(parts.length > 25);
	for (const [f, t] of parts) {
		assert.deepEqual(style(t).match(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|:\s*(white|black|gr[ae]y)\b/gi) ?? [], [], f);
		for (const [, name] of t.matchAll(/var\(--([a-z][\w-]*)/g)) assert.ok(css.includes(`--${name}:`) || t.includes(`--${name}:`), `${f}: --${name} has no value`);
	}
});

test('one font', () => {
	for (const [f, t] of parts) for (const [, font] of style(t).matchAll(/font(?:-family)?:([^;}]*(?:px|em|family)[^;}]*)/g)) assert.match(font, /var\(--roboto\)|inherit/, f);
	assert.match(css, /button, input, select \{ font-family: inherit; \}/); // a browser gives these a font of their own
});

test('the data colors named in app.css are the ones the scripts draw with', () => {
	const js = (f) => readFileSync(`src/lib/${f}`, 'utf8').toLowerCase(), value = (name) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))[1];
	for (const [name, f] of [['parking', 'parking.js'], ['parking-edge', 'parking.js'], ['marine', 'summons.js'], ['summons-edge', 'summons.js'], ['car', 'summons.js'], ['orange', 'injuries.js'], ['orange-red', 'injuries.js'],
		['orange', 'layers/dots.js'], ['orange-red', 'layers/dots.js'], ['yellow-orange', 'layers/dots.js'], ['off-white', 'layers/dots.js'], ['area-1', 'chart/ChartView.svelte'], ['area-2', 'chart/ChartView.svelte'], ['unknown', 'chart/Compare.svelte']])
		assert.ok(js(f).includes(value(name)), `--${name} is not in ${f}`);
});

test('every page has the same bar and menu', () => {
	const uses = (tag) => parts.filter(([, t]) => t.includes(`<${tag} `)).map(([f]) => f.split('/').at(-1)).sort();
	assert.deepEqual(uses('TopBar'), ['AboutShell.svelte', 'ChartView.svelte', 'Desktop.svelte']);
	assert.deepEqual(uses('PhoneBar'), ['AboutShell.svelte', 'ChartView.svelte', 'Phone.svelte']);
	assert.deepEqual(uses('Drawer'), ['AboutShell.svelte', 'Phone.svelte']);
});
