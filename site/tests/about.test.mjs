// About and the page under it (#154): CHEKPEDS's words as they were, and no link to a place that is not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (f) => readFileSync(f, 'utf8');
const about = read('src/routes/about/+page.svelte'), changes = read('src/routes/about/changes/+page.svelte');
const ids = (page) => [...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);

test("CHEKPEDS's text is word for word, links too (tests/fixtures/chekpeds-about.html: the pop-ups before #154)", () => {
	const words = (html) => html.replace(/<a [^>]*?href="([^"]*)"[^>]*>/g, ' [$1] ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
	const part = about.slice(about.indexOf('from crashmapper.org.</p>') + 'from crashmapper.org.</p>'.length, about.indexOf('</section>', about.indexOf('id="copyright"')));
	assert.equal(words(part), words(read('tests/fixtures/chekpeds-about.html')));
	assert.match(about, /Everything in this part is CHEKPEDS's text from crashmapper\.org/);
});

test('every line of both contents boxes, and every link to About on the site, names a heading or a word that is there', () => {
	for (const page of [about, changes]) {
		const all = ids(page), toc = [...page.slice(page.indexOf('const TOC'), page.indexOf('</script>')).matchAll(/\['([a-z0-9-]+)', /g)].map((m) => m[1]);
		assert.equal(new Set(all).size, all.length, 'an id twice');
		assert.ok(toc.length >= 8);
		assert.deepEqual(toc, [...page.matchAll(/<h[23] id="([^"]+)"/g)].map((m) => m[1]), 'the headings, in order');
	}
	let n = 0;
	for (const f of readdirSync('src', { recursive: true }).map((f) => join('src', String(f))).filter((f) => f.endsWith('.svelte')))
		for (const [, , id] of read(f).matchAll(/(\{ABOUT\}|\{changes\})#([a-z0-9-]+)/g)) { n++; assert.ok(ids(about + changes).includes(id), `${f}: #${id}`); }
	assert.ok(n >= 8, `${n} links`);
});

test('nothing is said twice: Help has no definitions or sources, and every source has its place on the changes page', () => {
	const help = read('src/lib/Modal.svelte');
	assert.doesNotMatch(help, /Source:|modified|90-foot|proven violation|enforcement record/i);
	for (const id of ['h9gi-nx95', '57p3-pdcj', 'bme5-7ty4', 'erm2-nwe9', 'q4hy-kbtf', 'LION', 'PAD', 'precincts-landing', 'BoardStat']) assert.ok(changes.includes(id), id);
});
