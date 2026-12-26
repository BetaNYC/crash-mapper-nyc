// A page's own code counts as loaded only when its style file came too (src/lib/code.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCode } from '../src/lib/code.js';

test('a style file that fails is a page that did not load', async () => {
	const page = new EventTarget(), says = (payload) => page.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload }));
	Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page) });
	assert.equal((await loadCode(async () => ({ default: 'page' }))).default, 'page');
	const bad = new Error('Unable to preload CSS');
	await assert.rejects(loadCode(async () => { says(bad); return { default: 'bare page' }; }), bad);
	await assert.rejects(loadCode(async () => undefined), /no code/); // the loader's way to say the code failed too
	assert.equal((await loadCode(async () => ({ default: 'page' }))).default, 'page', 'an old failure is forgotten');
});
