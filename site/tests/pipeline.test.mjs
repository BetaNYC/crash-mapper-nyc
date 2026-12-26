// The pipeline's pure parts, run as part of `npm test`: which months of illegal parking complaints a
// nightly build reads again (pipeline/parking_months.py, #36; standard-library Python), and which
// LION nodes are corners and what they are called (pipeline/fetch_intersections.py, #79; DuckDB,
// through uv).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('nightly month selection (pipeline/test_parking_months.py)', () => {
	const r = spawnSync('python3', ['-m', 'unittest', '-v', 'pipeline/test_parking_months.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});

for (const f of ['test_build.py', 'test_build_packs.py']) test(`the build on odd cases (pipeline/${f})`, () => {
	const r = spawnSync('uv', ['run', '--quiet', '--with', 'duckdb', 'python', '-m', 'unittest', '-v', `pipeline/${f}`], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('the nights around New Year (pipeline/test_new_year.py)', () => {
	const r = spawnSync('uv', ['run', '--quiet', '--with', 'duckdb', 'python', '-m', 'unittest', '-v',
		'pipeline/test_new_year.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('corner rule (pipeline/test_fetch_intersections.py)', () => {
	const r = spawnSync('uv', ['run', '--quiet', '--with', 'duckdb', '--with', 'pyogrio', '--with', 'pyarrow',
		'python', '-m', 'unittest', '-v', 'pipeline/test_fetch_intersections.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('district tables from NYC Planning Bytes 26d (pipeline/test_fetch_boundaries.py)', () => {
	const r = spawnSync('uv', ['run', '--quiet', '--with', 'duckdb', 'python', '-m', 'unittest', '-v',
		'pipeline/test_fetch_boundaries.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('top 50 per community district (pipeline/test_pick_intersections.py)', () => {
	const r = spawnSync('uv', ['run', '--quiet', '--with', 'duckdb', 'python', '-m', 'unittest', '-v',
		'pipeline/test_pick_intersections.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('traffic summonses, crashes and PAD fetchers (pipeline/test_summons.py)', () => {
	const r = spawnSync('uv', ['run', '--quiet', '--with', 'duckdb', 'python', '-m', 'unittest', '-v',
		'pipeline/test_summons.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('the history joined once and kept is the same table (pipeline/test_build_history.py)', () => {
	const r = spawnSync('uv', ['run', '--quiet', '--with', 'duckdb', 'python', '-m', 'unittest', '-v',
		'pipeline/test_build_history.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});
