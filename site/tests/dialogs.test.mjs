// Keyboard wiring for the pop-up pages and phone panels (#129).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (name) => readFileSync(new URL(`../src/lib/${name}.svelte`, import.meta.url), 'utf8');

test('the native modal routes all dismissals through its close event', () => {
	const modal = source('Modal');
	assert.match(modal, /<dialog [^>]*aria-labelledby="modal-title" [^>]*\{onclose\}/);
	assert.match(modal, /\.showModal\(\)/);
	assert.match(modal, /onclick=\{\(\) => dialog\.close\(\)\}/);
	assert.doesNotMatch(modal, /onclose\(\)/);
	assert.match(modal, /::backdrop/);
});

test('the phone sheet moves focus both ways and leaves Escape to an open modal', () => {
	const sheet = source('Sheet');
	assert.match(sheet, /const opener = document\.activeElement/);
	assert.match(sheet, /closeButton\.focus\(\)/);
	assert.match(sheet, /opener\.focus\(\)/);
	assert.match(sheet, /'Escape'.*!document\.querySelector\('dialog:modal'\).*onclose\(\)/);
	assert.doesNotMatch(sheet, /showModal|'Tab'/);
});
