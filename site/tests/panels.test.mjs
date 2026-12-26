// Full-screen map and folding panels (src/lib/panels.js), #102.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageSource } from './sample.mjs';
import { readFileSync } from 'node:fs';
import * as PN from '../src/lib/panels.js';

const q = (s) => new URLSearchParams(s);

test('defaults: everything open; on a phone the legend starts folded', () => {
	assert.deepEqual(PN.defaults(false), { full: false, options: true, stats: true, legend: true });
	assert.deepEqual(PN.defaults(true), { full: false, options: true, stats: true, legend: false });
	assert.deepEqual(PN.readPanels(q(''), false), PN.defaults(false));
	assert.deepEqual(PN.readPanels(q(''), true), PN.defaults(true));
});

test('the link: full=true and hide=..., only what differs from the defaults', () => {
	assert.equal(PN.writePanels(q('lat=1'), PN.defaults(false)).toString(), 'lat=1');
	assert.equal(PN.writePanels(q(''), { ...PN.defaults(false), full: true }).toString(), 'full=true');
	assert.equal(decodeURIComponent(PN.writePanels(q(''), { full: false, options: false, stats: false, legend: true }).toString()), 'hide=options,stats');
	// a phone never writes its folded legend: it is the phone's default
	assert.equal(PN.writePanels(q(''), PN.defaults(true), true).toString(), '');
	// round trip
	for (const p of [{ full: true, options: false, stats: true, legend: false }, { full: false, options: true, stats: false, legend: true }])
		assert.deepEqual(PN.readPanels(PN.writePanels(q('zoom=15'), p), false), p);
	// stale keys are replaced
	assert.equal(PN.writePanels(q('full=true&hide=stats'), PN.defaults(false)).toString(), '');
	// unknown or junk values are ignored
	assert.deepEqual(PN.readPanels(q('full=yes&hide=,foo,'), false), PN.defaults(false));
});

test('full screen hides every panel, and folding one keeps the others', () => {
	const p = { full: true, options: true, stats: true, legend: true };
	for (const k of PN.PANELS) assert.equal(PN.shown(p, k), false);
	const q2 = { full: false, options: true, stats: false, legend: true };
	assert.equal(PN.shown(q2, 'stats'), false);
	assert.equal(PN.shown(q2, 'options'), true);
});

test('page: one full-screen button per layout, pressed state, Escape, the link, a map resize', () => {
	const page = pageSource();
	assert.equal((page.match(/class="full-btn[^"]*" aria-pressed=\{s\.panels\.full\}/g) ?? []).length, 2, 'desktop and phone');
	assert.match(page, /aria-label="Full-screen map"/);
	assert.match(page, /writePanels\(q, panels, compact\)/);
	assert.match(page, /compact = s\.phone \|\| innerHeight < SHORT_PX/);
	assert.match(page, /readPanels\(q, compact\)/);
	assert.match(page, /tick\(\)\.then\(\(\) => map\?\.resize\(\)\)/);
	assert.match(page, /e\.key === 'Escape' && s\.panels\.full/);
	// every panel folds on its own and comes back
	assert.match(page, /setPanel\('legend', false\)/);
	assert.match(page, /setPanel\('legend', true\)/);
	assert.match(page, /setPanel\('stats', false\)/);
	assert.match(page, /setPanel\('stats', true\)/);
	assert.match(page, /setPanel\('options', e\.currentTarget\.open\)/);
});
