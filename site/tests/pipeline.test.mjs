// The pipeline's pure parts, run as part of `npm test` (#36): which months of illegal parking
// complaints a nightly build reads again (pipeline/parking_months.py). Standard-library Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('nightly month selection (pipeline/test_parking_months.py)', () => {
	const r = spawnSync('python3', ['-m', 'unittest', '-v', 'pipeline/test_parking_months.py'], { cwd: root, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || r.stdout);
});
