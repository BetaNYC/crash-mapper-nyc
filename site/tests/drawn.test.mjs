// Drawn areas (#86): up to two in a link, old one-shape links still open, bad ones are ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaName, inside, readDrawn, writeDrawn } from '../src/lib/drawn.js';

const A = [[-74, 40.7], [-73.99, 40.7], [-73.99, 40.71]], B = [[-73.9, 40.8], [-73.89, 40.8], [-73.89, 40.81], [-73.9, 40.81]];

test('a link keeps both shapes and their names', () => {
	const q = new URLSearchParams();
	writeDrawn(q, [{ name: '9th Ave & "Hell\'s Kitchen"', ring: A }, { name: '', ring: B }]);
	const back = readDrawn(new URLSearchParams(q.toString()));
	assert.deepEqual(back, [{ name: '9th Ave & "Hell\'s Kitchen"', ring: A }, { name: '', ring: B }]);
	assert.deepEqual(back.map((_, i) => areaName(back, i)), ['9th Ave & "Hell\'s Kitchen"', 'Area 2']);
});
test('an old link with one shape still opens, encoded once or twice', () => {
	for (const v of [JSON.stringify(A), encodeURIComponent(JSON.stringify(A))])
		assert.deepEqual(readDrawn(new URLSearchParams({ lngLats: v })), [{ name: '', ring: A }]);
});
test('a broken shape is left out, not half-read', () => {
	for (const v of ['', '[]', 'nope', '%', '[[1,2],[3,4]]', '[["a",1],[1,2],[3,4]]', '{"a":1}', 'null'])
		assert.deepEqual(readDrawn(new URLSearchParams({ lngLats: v })), [], v);
	assert.deepEqual(readDrawn(new URLSearchParams()), []);
});
test('inside', () => {
	assert.ok(inside([-73.895, 40.805], B));
	assert.ok(!inside([-73.88, 40.805], B));
});
