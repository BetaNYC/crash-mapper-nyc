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

/** The "run: |" text of a workflow's step. */
const step = (name, title) => does(name).split(`- name: ${title}`)[1].split('run: |\n')[1].split(/\n {6}\S/)[0].replaceAll(/^ {10}/gm, '');

test('put-back stops every run of the build that has not ended, also one that starts running between two questions', () => {
	const at = mkdtempSync(join(tmpdir(), 'gh-')), text = step('put-back.yml', 'Turn off the build workflow, and stop its runs');
	// Run 7 goes from waiting to running after each question about one state; 8 ends only at the second cancel; 9 ended long ago.
	writeFileSync(join(at, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs'), { execFileSync } = require('node:child_process');
const f = process.env.AT + '/state.json', s = JSON.parse(fs.readFileSync(f)), a = process.argv.slice(2), line = a.join(' ');
fs.appendFileSync(process.env.AT + '/calls', line + '\\n');
let code = 0;
if (line === 'workflow disable deploy.yml') s.off = true;
else if (a[0] === 'api') {
	if (process.env.DOWN) process.exit(1);
	const one = line.match(/status=(\\w+)/)?.[1];
	const runs = s.runs.filter((r) => !one || r.status === one);
	process.stdout.write(execFileSync('jq', ['-r', a[a.indexOf('--jq') + 1]], { input: JSON.stringify({ workflow_runs: runs }) }));
	if (one) for (const r of s.runs) if (r.id === 7 && r.status !== 'completed') r.status = one === 'queued' ? 'queued' : 'in_progress';
} else if (a[0] === 'run' && a[1] === 'cancel') {
	const r = s.runs.find((r) => String(r.id) === a[2]);
	if (r.status === 'completed' || (r.left ??= 0) > 0) { r.left--; code = 1; } else r.status = 'completed';
} else code = 9;
fs.writeFileSync(f, JSON.stringify(s));
process.exit(code);
`);
	chmodSync(join(at, 'gh'), 0o755);
	const run = (runs, DOWN = '') => {
		writeFileSync(join(at, 'state.json'), JSON.stringify({ runs }));
		writeFileSync(join(at, 'calls'), '');
		const r = spawnSync('bash', ['-e', '-c', text], { encoding: 'utf8', env: { ...process.env, PATH: `${at}:${process.env.PATH}`, AT: at, DOWN, GH_REPO: 'x/y', PAUSE: '0' } });
		return { ...r, ...JSON.parse(readFileSync(join(at, 'state.json'), 'utf8')), calls: readFileSync(join(at, 'calls'), 'utf8') };
	};
	const r = run([{ id: 7, status: 'waiting' }, { id: 8, status: 'pending', left: 1 }, { id: 9, status: 'completed' }]);
	assert.equal(r.status, 0, r.stderr);
	assert.ok(r.off);
	assert.deepEqual(r.runs.map((x) => x.status), ['completed', 'completed', 'completed']);
	assert.ok(r.calls.startsWith('workflow disable'), 'off first, so no new run can start');
	assert.doesNotMatch(r.calls, /cancel 9/);
	assert.equal(run([{ id: 8, status: 'in_progress', left: 99 }]).status, 1, 'a run that will not stop: nothing is put back');
	assert.equal(run([], 'yes').status, 1, 'GitHub does not say what runs: nothing is put back');
	const flow = does('put-back.yml');
	assert.ok(flow.indexOf(', and stop its runs') < flow.indexOf('actions/deploy-pages'));
	assert.match(flow, /group: put-back/, 'a push cannot push it out of the queue');
});
