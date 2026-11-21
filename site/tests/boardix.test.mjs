// The top 50 per community board (#83): which picks get a list, and how the file's rows read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { boardId, boardPoints, boardRows } from '../src/lib/boardix.js';

test('boardId: the 59 districts get a list; Joint Interest Areas and others do not', () => {
	assert.equal(boardId('306'), '306');
	assert.equal(boardId(306), '306');
	assert.equal(boardId('Brooklyn, Community Board 306'), '306'); // chart page key
	assert.equal(boardId('318'), '318');
	assert.equal(boardId('503'), '503');
	for (const k of ['164', '226', '355', '480', '595', '319', '613', '', null, 'Brooklyn']) assert.equal(boardId(k), '', String(k));
});

const data = {
	cols: ['cd_rank', 'name', 'crashcount', 'persons_injured', 'lon', 'lat'],
	boards: { 306: [[1, 'BUSH STREET & HAMILTON AVENUE', 21, 30, -74.0, 40.67], [2, 'A & B', 15, 16, -73.99, 40.68]] }
};

test('boardRows: arrays to objects in rank order; unknown board is empty', () => {
	const rows = boardRows(data, '306');
	assert.equal(rows.length, 2);
	assert.deepEqual(rows[0], { cd_rank: 1, name: 'BUSH STREET & HAMILTON AVENUE', crashcount: 21, persons_injured: 30, lon: -74.0, lat: 40.67 });
	assert.deepEqual(boardRows(data, '101'), []);
	assert.deepEqual(boardRows(null, '306'), []);
});

test('boardPoints: one numbered point per intersection', () => {
	const fc = boardPoints(boardRows(data, '306'));
	assert.equal(fc.features.length, 2);
	assert.deepEqual(fc.features[1].geometry.coordinates, [-73.99, 40.68]);
	assert.equal(fc.features[1].properties.rank, 2);
});

// The real file, when a build has made it: 59 boards, 1 to 50 rows each, ranks 1..n in order.
const real = new URL('../static/data/ix_cd.json', import.meta.url);
test('real data: every board has at most 50, ranked 1..n by count', { skip: !existsSync(real) }, () => {
	const d = JSON.parse(readFileSync(real, 'utf8'));
	assert.equal(Object.keys(d.boards).length, 59);
	for (const id of Object.keys(d.boards)) {
		assert.ok(boardId(id), id);
		const rows = boardRows(d, id);
		assert.ok(rows.length >= 1 && rows.length <= 50, id);
		rows.forEach((r, i) => {
			assert.equal(r.cd_rank, i + 1);
			if (i) assert.ok(rows[i - 1].crashcount >= r.crashcount, `${id} rank ${r.cd_rank}`);
			assert.ok(r.persons_injured >= r.pedestrians_injured + r.cyclists_injured + r.motorists_injured);
		});
	}
});
