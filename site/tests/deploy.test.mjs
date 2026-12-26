// The deploy: what goes out, and what must not (#142).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const flow = (name) => readFileSync(join(root, '.github/workflows', name), 'utf8');
/** What a workflow does, without its comments. */
const does = (name) => flow(name).split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');

test('a run that was waiting when a saved version was put back does not publish over it', () => {
	const deploy = does('deploy.yml').split('\n  deploy:\n')[1], check = deploy.match(/run: (test .*)/)?.[1];
	assert.ok(check && deploy.indexOf(check) < deploy.indexOf('actions/deploy-pages'), 'it asks right before it publishes');
	const bin = mkdtempSync(join(tmpdir(), 'gh-'));
	writeFileSync(join(bin, 'gh'), '#!/bin/sh\n[ "$STATE" ] || exit 1\necho "$STATE"\n');
	chmodSync(join(bin, 'gh'), 0o755);
	const ask = (STATE) => spawnSync('bash', ['-e', '-c', check], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STATE, GITHUB_REPOSITORY: 'x/y' } }).status;
	assert.deepEqual([ask('active'), ask('disabled_manually'), ask('')], [0, 1, 1]);
});
