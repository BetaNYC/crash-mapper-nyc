// The deploy (#142): data and site apart, the data kept in a release, one workflow that publishes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const flow = (name) => readFileSync(join(root, '.github/workflows', name), 'utf8');
/** What a workflow does, without its comments. */
const does = (name) => flow(name).split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');

test('one workflow publishes, and the put-back button turns off that one', () => {
	const publish = readdirSync(join(root, '.github/workflows')).filter((f) => does(f).includes('actions/deploy-pages'));
	assert.deepEqual(publish.sort(), ['deploy.yml', 'put-back.yml']);
	assert.match(does('put-back.yml'), /gh workflow disable deploy\.yml/);
	assert.doesNotMatch(does('data.yml'), /gh workflow enable/, 'the nightly run must not turn it on again');
	assert.match(does('data.yml'), /state" = active/, 'and says so instead of failing while it is off');
});

test('a push asks the City for nothing; the nightly run is where the data is built', () => {
	for (const script of ['fetch_crashes', 'fetch_summons', 'fetch_pad', 'build.py', 'build_parking', 'SOCRATA']) {
		assert.ok(!does('deploy.yml').includes(script), script);
		assert.ok(does('data.yml').includes(script), script);
	}
	assert.doesNotMatch(does('deploy.yml'), /schedule:/);
	assert.match(does('data.yml'), /cron: "17 12 \* \* \*"/);
	assert.doesNotMatch(does('data.yml'), /push:/);
});

test('the guards are all there: plates checked before the data is kept and again before it goes out, summons copies', () => {
	const data = does('data.yml'), deploy = does('deploy.yml');
	assert.ok(data.indexOf('check_no_plates.py') > data.indexOf('build_packs.py') && data.indexOf('check_no_plates.py') < data.indexOf('data_store.sh save'));
	assert.ok(deploy.indexOf('check_no_plates.py') > deploy.indexOf('data_store.sh restore') && deploy.indexOf('check_no_plates.py') < deploy.indexOf('npm run build'));
	assert.match(data, /key: summons-raw-/); // check-summons.yml copies these to the release "history" each month
	assert.match(does('check-summons.yml'), /restore-keys: summons-raw-[\s\S]*gh release upload history summons-pulls\.tgz/);
	assert.match(data, /summons-pulls\.tgz/);
});

test('the site does not go out without one of its pages (#154)', () => {
	const deploy = does('deploy.yml'), line = deploy.split('\n').find((l) => l.includes('for page in'))?.trim() ?? '';
	assert.ok(deploy.indexOf('for page in') > deploy.indexOf('npm run build') && deploy.indexOf('for page in') < deploy.indexOf('upload-pages-artifact'));
	const at = mkdtempSync(join(tmpdir(), 'pages-')), run = () => spawnSync('bash', ['-e', '-c', line], { cwd: at }).status;
	for (const under of ['changes', 'whats-changed']) mkdirSync(join(at, 'build/about', under), { recursive: true });
	for (const page of ['index.html', 'about/index.html', 'about/changes/index.html', 'about/whats-changed/index.html']) {
		assert.notEqual(run(), 0, `without ${page}`);
		writeFileSync(join(at, 'build', page), 'x');
	}
	assert.equal(run(), 0);
});

// ---- scripts/data_store.sh against a stand-in for gh that keeps the release in a folder
const GH = `#!/usr/bin/env bash
echo "$*" >> "$STORE/calls"
case "$GH_DOWN:$1 $2" in all:*|view:"release view"|file:"release download") echo "HTTP 502" >&2; exit 1 ;; esac
case "$1 $2" in
  "release view") [ -d "$STORE/$3" ] || { echo "release not found" >&2; exit 1; }; [ $# -le 3 ] || ls "$STORE/$3" ;;
  "release list") ;;
  "release create") mkdir -p "$STORE/$3" ;;
  "release upload") cp "$4" "$STORE/$3/" ;;
  "release download") cp "$STORE/$3/$5" "$7/" ;;
  "release delete-asset") mv "$STORE/$3/$4" "$STORE/gone-$4" ;;
  *) echo "unexpected: $*" >&2; exit 9 ;;
esac
`;
function store() {
	const at = mkdtempSync(join(tmpdir(), 'store-'));
	mkdirSync(join(at, 'bin'));
	writeFileSync(join(at, 'bin/gh'), GH);
	chmodSync(join(at, 'bin/gh'), 0o755);
	let n = 0;
	const gh = (GH_DOWN) => (...a) => spawnSync('bash', [join(root, 'scripts/data_store.sh'), ...a], { encoding: 'utf8', env: { ...process.env, PATH: `${join(at, 'bin')}:${process.env.PATH}`, STORE: at, GH_DOWN } });
	const run = gh(''), down = gh('all'), nofile = gh('file'), flaky = gh('view'); // flaky: GitHub answers, but not about the release
	/** The smallest folder that is whole (pipeline/check_data.py): two months, and its list of files. by: other months, per kind. */
	const data = (text, rows = 1000, by = {}) => {
		const crashes = by.crashes ?? { '2026-12': rows - 100, '2027-01': 100 }, layers = Object.entries(by).filter(([k]) => k !== 'crashes');
		const said = {
			'totals/citywide.json': { from: '2026-12', month: Object.keys(crashes).map((m) => +m.slice(0, 4) * 12 + +m.slice(5) - (2026 * 12 + 12)), crashes: Object.values(crashes) },
			...Object.fromEntries(layers.map(([k, months]) => [`${k}/meta.json`, { months: Object.entries(months).map(([month, n]) => ({ month, [k === 'parking' ? 'complaints' : 'summonses']: n })) }]))
		};
		const d = join(at, `built-${n++}`), packs = ['index.json', ...Object.keys(said), ...['hurt', 'none'].flatMap((s) => ['2026-12', '2027-01'].map((m) => `${s}/m/${m}.bin`))].map((f) => `packs/abc/${f}`);
		const size = Object.fromEntries(['hurt', 'none'].map((s) => [s, { m: { '2026-12': 1, '2027-01': 1 } }])), files = {};
		for (const f of [...packs, 'boundaries/borough.geojson']) {
			mkdirSync(join(d, f, '..'), { recursive: true });
			const words = f.endsWith('index.json') ? JSON.stringify({ size, text }) : f.endsWith('.json') && f.startsWith('packs') ? JSON.stringify(said[f.slice('packs/abc/'.length)]) : text;
			writeFileSync(join(d, f), words);
			files[f] = Buffer.byteLength(words);
		}
		writeFileSync(join(d, 'packs/abc/files.json'), JSON.stringify(files));
		writeFileSync(join(d, 'meta.json'), JSON.stringify({ build: 'abc', min_month: '2026-12', max_month: '2027-01', rows, text }));
		return d;
	};
	const put = (stamp, version, rows = 1000, d = data(stamp, rows)) => { const name = `site-data-${stamp}-${rows}-${version}.tar.zst`; mkdirSync(join(at, 'data'), { recursive: true }); assert.equal(spawnSync('bash', ['-c', `tar -C "${d}" -cf - . | zstd -q -o "${join(at, 'data', name)}"`]).status, 0); return name; };
	return { at, run, down, flaky, nofile, data, put, version: run('version').stdout.trim() };
}

test('data store: kept data comes back whole; no data for this code ends with 3; half-built data is refused', () => {
	const s = store();
	assert.match(s.version, /^[0-9a-f]{16}$/);
	assert.equal(s.run('restore', join(s.at, 'out')).status, 3, 'no release yet');
	const saved = s.run('save', s.data('tonight'));
	assert.equal(saved.status, 0, saved.stderr);
	assert.match(saved.stdout, new RegExp(`^site-data-\\d{8}T\\d{6}Z-1000-${s.version}\\.tar\\.zst\\n$`), 'only the name');
	const back = s.run('restore', join(s.at, 'out'));
	assert.equal(back.status, 0, back.stderr);
	assert.equal(back.stdout, saved.stdout);
	assert.equal(readFileSync(join(s.at, 'out/packs/abc/hurt/m/2026-12.bin'), 'utf8'), 'tonight');
	assert.equal(s.run('restore', join(s.at, 'out')).status, 1, 'never replaces a folder that is there');
});

test('data store: data that is not whole is never kept, and never pushes out the last good one', () => {
	const s = store(), good = s.put('20260101T000000Z', s.version), before = () => readdirSync(join(s.at, 'data'));
	const refused = (hurt, says, rows) => { const d = s.data('half', rows); hurt(d); const r = s.run('save', d); assert.equal(r.status, 1, says); assert.match(r.stderr, new RegExp(says)); assert.deepEqual(before(), [good]); };
	const hide = (f) => (d) => renameSync(join(d, f), join(d, `.${f.replaceAll('/', '-')}`));
	refused(hide('packs/abc/hurt/m/2027-01.bin'), 'hurt/m/2027-01.bin is missing');
	refused((d) => writeFileSync(join(d, 'packs/abc/none/m/2026-12.bin'), ''), 'none/m/2026-12.bin is 0 bytes');
	refused((d) => writeFileSync(join(d, 'boundaries/borough.geojson'), 'cut'), 'borough.geojson is 3 bytes');
	refused(hide('packs/abc/files.json'), 'no list of files');
	refused((d) => writeFileSync(join(d, 'meta.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8')), max_month: '2027-02' })), 'hurt/m/2027-02.bin is not in the list');
	refused(() => {}, 'only 989 crashes, and 1000 in the data kept last', 989);
	assert.equal(s.run('save', s.data('fine', 990)).status, 0, 'the City takes a few back now and then');
	assert.equal(before().length, 2);
});

test('data store: a month that is gone or far smaller than in the last data is not kept; a person can say once that fewer is right', () => {
	const s = store(), before = () => readdirSync(join(s.at, 'data')).length;
	const last = { crashes: { '2026-10': 7831, '2026-11': 7105, '2026-12': 4998 }, parking: { '2026-10': 59307, '2026-11': 56941, '2026-12': 41088 }, summons: { '2026-08': 54030, '2026-09': 49477 } };
	const rows = 2_315_159, change = (kind, months) => ({ ...last, [kind]: Object.fromEntries(Object.entries({ ...last[kind], ...months }).filter(([, n]) => n !== null)) });
	let night = 0;
	const save = (by, n = rows, ...more) => {
		const r = s.run('save', s.data('new', n, by), ...more), name = r.stdout.trim();
		// one a night: two saves in one second would have the same time in their names
		if (name) renameSync(join(s.at, 'data', name), join(s.at, 'data', name.replace(/\d{8}T/, `202601${10 + night++}T`)));
		return r;
	};
	assert.equal(save(last).status, 0, 'the first one');
	const no = (r, says) => { assert.equal(r.status, 1, says); assert.match(r.stderr, new RegExp(says)); assert.equal(before(), 1, says); };
	// November is 0.31% of all crashes: far under the 1%
	no(save(change('crashes', { '2026-11': null }), rows - 7105), 'no crashes at all in 2026-11');
	no(save(change('crashes', { '2026-11': null }), rows - 7105, '--fewer-ok'), 'no crashes at all in 2026-11'); // the City has some every month
	no(save(change('crashes', { '2026-11': null, '2026-12': null }), rows - 12103), 'no crashes at all in 2026-11, and 7105 in the data kept last');
	no(save(change('crashes', { '2026-11': 5600 })), 'only 5600 crashes in 2026-11, and 7105 in the data kept last[^]*gh workflow run data.yml -f fewer_ok=true');
	no(save(change('parking', { '2026-11': null }), rows, '--fewer-ok'), 'no complaints at all in 2026-11');
	no(save(change('parking', { '2026-10': 40000 })), 'only 40000 complaints in 2026-10');
	no(save(change('summons', { '2026-08': 1 })), 'only 1 summonses in 2026-08');
	no(save(change('summons', { '2026-08': null, '2026-09': null }), rows, '--fewer-ok'), 'no summonses');
	no(save({ crashes: last.crashes, parking: last.parking }), 'no summonses at all in 2026-08, and 54030');
	no(save(last, 2_200_000), 'only 2200000 crashes, and 2315159');
	// normal nights: a little less here and there, and a new month that begins, then starts over
	assert.equal(save({ ...change('crashes', { '2026-11': 7000, '2027-01': 60 }), parking: { ...last.parking, '2027-01': 1500 } }).status, 0, 'a new month');
	const january = { ...last.parking, '2027-01': 300 };
	assert.equal(save({ ...change('crashes', { '2027-01': 20 }), parking: january }).status, 0, 'the first days of a month may be far fewer');
	assert.match(save(change('crashes', { '2027-01': 20 })).stderr, /no complaints at all in 2027-01, and 300/, 'but not gone');
	// a person says so: once, and that data is what the next night is measured by
	const r = save(change('crashes', { '2026-11': 5000 }), 2_200_000, '--fewer-ok'); // January goes too: a month a person lets go
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stderr, /only 5000 crashes in 2026-11.*a person said that is right/);
	assert.equal(save(change('crashes', { '2026-11': 5001 }), 2_200_001).status, 0);
	assert.equal(save(change('crashes', { '2026-11': 2000 }), 2_197_000).status, 1, 'the next time it stops again');
	assert.match(flow('data.yml'), /fewer_ok:[^]*type: boolean[^]*data_store\.sh save site\/static\/data \$\{\{ inputs\.fewer_ok && '--fewer-ok' \|\| '' \}\}/);
	assert.match(readFileSync(join(root, 'docs/build-notes.md'), 'utf8'), /gh workflow run data\.yml -f fewer_ok=true/);
});

test('data store: a month of summonses the last data had never goes by itself, a person can let it go; one it never had is NYPD\'s gap', () => {
	const s = store(), crashes = { '2026-10': 7831, '2026-11': 7105, '2026-12': 4998 };
	let night = 0;
	const save = (summons, not_published = [], ...more) => {
		const d = s.data('new', 1000, { crashes, summons }), f = join(d, 'packs/abc/summons/meta.json'), list = join(d, 'packs/abc/files.json');
		writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), not_published })); // as build_summons.py says it
		writeFileSync(list, JSON.stringify({ ...JSON.parse(readFileSync(list, 'utf8')), 'packs/abc/summons/meta.json': readFileSync(f).length }));
		const r = s.run('save', d, ...more), name = r.stdout.trim();
		if (name) renameSync(join(s.at, 'data', name), join(s.at, 'data', name.replace(/\d{8}T/, `202601${10 + night++}T`)));
		return r;
	};
	assert.equal(save({ '2026-08': 54030, '2026-09': 49477, '2026-10': 20000 }).status, 0);
	// October falls off our list of months as November comes: the build then calls it "not published"
	const lost = [{ '2026-08': 54030, '2026-09': 49477, '2026-11': 48000 }, ['2026-10']];
	const r = save(...lost);
	assert.equal(r.status, 1, 'October was a small newest month, and is still a loss');
	assert.match(r.stderr, /no summonses at all in 2026-10, and 20000 in the data kept last[^]*fewer_ok=true/);
	assert.equal(save({ '2026-08': 54030, '2026-09': 49477 }).status, 1, 'also with nothing after it');
	const ok = save(...lost, '--fewer-ok');
	assert.equal(ok.status, 0, ok.stderr);
	assert.match(ok.stderr, /no summonses at all in 2026-10.*a person said that is right/);
	assert.equal(save(...lost).status, 0, 'once is enough');
	assert.equal(save({ ...lost[0], '2027-01': 41000 }, ['2026-10', '2026-12']).status, 0, 'December was never there: NYPD has not published it');
});

test('data store: the last data did not come, so there is nothing to compare with: not kept', () => {
	const s = store(), good = s.put('20260101T000000Z', s.version), broken = s.put('20260102T000000Z', s.version);
	writeFileSync(join(s.at, 'data', broken), 'not a file');
	assert.equal(s.run('save', s.data('half', 989)).status, 1, 'a broken one is passed over for the one before it');
	const r = s.nofile('save', s.data('new'));
	assert.equal(r.status, 1);
	assert.match(r.stderr, /did not come/);
	assert.deepEqual(readdirSync(join(s.at, 'data')).sort(), [good, broken]);
});

test('data store: the newest file wins, a broken one falls back to the one before, other code\'s data is not used', () => {
	const s = store();
	s.put('20260101T000000Z', s.version);
	const good = s.put('20260102T000000Z', s.version), broken = s.put('20260103T000000Z', s.version);
	const cut = s.data('cut');
	writeFileSync(join(cut, 'packs/abc/hurt/m/2026-12.bin'), '');
	s.put('20260105T000000Z', s.version, 1000, cut); // it unpacks, but it is not whole
	s.put('20260104T000000Z', '0123456789abcdef');
	writeFileSync(join(s.at, 'data', broken), 'not a file');
	const r = s.run('restore', join(s.at, 'out'));
	assert.equal(r.status, 0, r.stderr);
	assert.equal(r.stdout.trim(), good);
	assert.equal(JSON.parse(readFileSync(join(s.at, 'out/meta.json'), 'utf8')).text, '20260102T000000Z');
});

test('data store: the last four are kept', () => {
	const s = store();
	for (let d = 1; d <= 5; d++) s.put(`2026010${d}T000000Z`, s.version);
	assert.equal(s.run('save', s.data('new')).status, 0);
	const left = readdirSync(join(s.at, 'data')).sort();
	assert.equal(left.length, 4);
	assert.match(left[0], /20260103/);
	assert.ok(left.some((f) => !f.includes('T000000Z')), 'the new one is there');
});

test('data store: GitHub not answering is an error, never "build the data again"', () => {
	const s = store();
	s.put('20260101T000000Z', s.version);
	for (const gh of [s.down, s.flaky]) { // flaky: the list of releases still comes, as when one page of GitHub is slow
		assert.equal(gh('restore', join(s.at, 'out')).status, 1);
		assert.ok(!existsSync(join(s.at, 'out')));
		assert.equal(gh('save', s.data('new')).status, 1);
	}
	assert.doesNotMatch(readFileSync(join(s.at, 'calls'), 'utf8'), /create|upload|delete/);
});

test('a run that was waiting when a saved version was put back does not publish over it', () => {
	const deploy = does('deploy.yml').split('\n  deploy:\n')[1], check = deploy.match(/run: (test .*)/)?.[1];
	assert.ok(check && deploy.indexOf(check) < deploy.indexOf('actions/deploy-pages'), 'it asks right before it publishes');
	const bin = mkdtempSync(join(tmpdir(), 'gh-'));
	writeFileSync(join(bin, 'gh'), '#!/bin/sh\n[ "$STATE" ] || exit 1\necho "$STATE"\n');
	chmodSync(join(bin, 'gh'), 0o755);
	const ask = (STATE) => spawnSync('bash', ['-e', '-c', check], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STATE, GITHUB_REPOSITORY: 'x/y' } }).status;
	assert.deepEqual([ask('active'), ask('disabled_manually'), ask('')], [0, 1, 1]);
});

test('1.0\'s scripts go out next to the new ones: an old page in the browser asks for them (#152)', () => {
	const at = mkdtempSync(join(tmpdir(), 'old-')), put = (f, text) => { mkdirSync(join(at, f, '..'), { recursive: true }); writeFileSync(join(at, f), text); };
	const files = { 'index.html': 'old', '_app/version.json': 'old', '_app/immutable/nodes/2.old.js': 'old', '_app/immutable/assets/duckdb-eh.old.wasm': 'old', 'data/meta.json': 'old' };
	for (const [f, text] of Object.entries(files)) put(`saved/${f}`, text);
	for (const f of ['index.html', '_app/version.json', '_app/immutable/nodes/2.new.js', 'data/meta.json']) put(`site/build/${f}`, 'new');
	assert.equal(spawnSync('tar', ['czf', join(at, 'site.tar.gz'), '-C', join(at, 'saved'), '.']).status, 0);
	put('bin/gh', '#!/bin/sh\n[ "$*" = "release download release-1.0 -p site.tar.gz -D $RUNNER_TEMP" ] && cp site.tar.gz "$RUNNER_TEMP/"\n');
	chmodSync(join(at, 'bin/gh'), 0o755);
	mkdirSync(join(at, 'tmp'));
	const r = spawnSync('bash', ['-e', '-c', step('deploy.yml', "Keep 1.0's scripts")], { cwd: at, encoding: 'utf8', env: { ...process.env, PATH: `${join(at, 'bin')}:${process.env.PATH}`, RUNNER_TEMP: join(at, 'tmp') } });
	assert.equal(r.status, 0, r.stderr);
	const has = (f) => (existsSync(join(at, 'site/build', f)) ? readFileSync(join(at, 'site/build', f), 'utf8') : 'none');
	assert.deepEqual([...Object.keys(files), '_app/immutable/nodes/2.new.js'].map(has), ['new', 'new', 'old', 'old', 'new', 'new']);
	const deploy = does('deploy.yml');
	assert.ok(deploy.indexOf("Keep 1.0's scripts") > deploy.indexOf('npm run build') && deploy.indexOf("Keep 1.0's scripts") < deploy.indexOf('upload-pages-artifact'));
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

test('put-back makes a page saved for github.io/crash-mapper-nyc work at the root of crashmapper.nyc', () => {
	const at = mkdtempSync(join(tmpdir(), 'saved-'));
	mkdirSync(join(at, 'saved/about'), { recursive: true });
	for (const f of ['saved/index.html', 'saved/about/index.html']) writeFileSync(join(at, f), 'version: "1",\n\t\tassets: "/crash-mapper-nyc"\n');
	const r = spawnSync('bash', ['-e', '-c', step('put-back.yml', 'Point the saved pages at crashmapper.nyc')], { cwd: at, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr);
	for (const f of ['saved/index.html', 'saved/about/index.html']) assert.equal(readFileSync(join(at, f), 'utf8'), 'version: "1",\n\t\tassets: ""\n');
	assert.ok(!does('deploy.yml').includes('BASE_PATH'), 'built for the root');
});
