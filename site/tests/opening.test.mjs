// Where the map opens when the link names no place (src/lib/opening.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITY, FLOOR, FOUR, covered, openingView } from '../src/lib/opening.js';
import { defaults } from '../src/lib/panels.js';

const mercator = ([lon, lat]) => [(512 * (lon + 180)) / 360, 256 - (256 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
/** Where a box lands on the screen: how far inside each edge of the part you can see. */
function inside(box, w, h, phone, panels) {
	const v = openingView(w, h, phone, panels), c = covered(phone, panels), [mx, my] = mercator(v.center), px = 2 ** v.zoom;
	const at = (p) => { const [x, y] = mercator(p); return [w / 2 + (x - mx) * px, h / 2 + (y - my) * px]; };
	const [x0, y1] = at([box[0], box[1]]), [x1, y0] = at([box[2], box[3]]);
	return { left: x0 - c.left, right: w - c.right - x1, top: y0 - c.top, bottom: h - c.bottom - y1, zoom: v.zoom };
}
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.5, `${what}: ${a}, ${b}`);

test('a computer, a tablet and a wide phone: all of the city, in the middle of what you see', () => {
	for (const [w, h, phone] of [[1920, 1080, false], [1440, 900, false], [1280, 720, false], [820, 1180, false], [768, 1024, false], [951, 537, false], [669, 820, true]]) {
		const at = inside(CITY, w, h, phone, defaults(phone)), size = `${w}x${h}`;
		for (const k of ['left', 'right', 'top', 'bottom']) assert.ok(at[k] >= 7.5, `${size}: ${k} ${at[k]}`);
		near(at.left, at.right, `${size} left and right`);
		near(at.top, at.bottom, `${size} top and bottom`);
		assert.ok(Math.min(at.left, at.top) < 13, `${size}: as big as fits`);
	}
});

test('a phone: four boroughs whole; Staten Island is what is cut', () => {
	for (const [w, h] of [[390, 844], [430, 932], [466, 678], [360, 740], [377, 580]]) {
		const four = inside(FOUR, w, h, true, defaults(true)), city = inside(CITY, w, h, true, defaults(true)), size = `${w}x${h}`;
		for (const k of ['left', 'right', 'top', 'bottom']) assert.ok(four[k] >= 0, `${size}: ${k} ${four[k]}`);
		assert.ok(city.left < 0 && four.zoom >= FLOOR, size);
	}
});

test('panels folded away: the city moves into the room they leave', () => {
	const open = inside(CITY, 1440, 900, false, defaults()), full = inside(CITY, 1440, 900, false, { ...defaults(), full: true });
	assert.ok(full.zoom > open.zoom);
	near(full.left, full.right, 'left and right');
});
