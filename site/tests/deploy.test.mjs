// The deploy (#142): data and site apart, the data kept in a release, one workflow that publishes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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

// ---- scripts/data_store.sh against a stand-in for gh that keeps the release in a folder
const GH = `#!/usr/bin/env bash
echo "$*" >> "$STORE/calls"
[ -z "$GH_DOWN" ] || { echo "could not connect" >&2; exit 1; }
case "$1 $2" in
  "release view") [ -d "$STORE/$3" ] || exit 1; [ $# -le 3 ] || ls "$STORE/$3" ;;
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
	const run = (...a) => spawnSync('bash', [join(root, 'scripts/data_store.sh'), ...a], { encoding: 'utf8', env: { ...process.env, PATH: `${join(at, 'bin')}:${process.env.PATH}`, STORE: at, GH_DOWN: '' } });
	const down = (...a) => spawnSync('bash', [join(root, 'scripts/data_store.sh'), ...a], { encoding: 'utf8', env: { ...process.env, PATH: `${join(at, 'bin')}:${process.env.PATH}`, STORE: at, GH_DOWN: '1' } });
	const data = (text) => { const d = join(at, `built-${n++}`); for (const f of ['meta.json', 'packs/index.json', 'boundaries/borough.geojson']) { mkdirSync(join(d, f, '..'), { recursive: true }); writeFileSync(join(d, f), text); } return d; };
	const put = (stamp, version) => { const d = data(stamp), name = `site-data-${stamp}-${version}.tar.zst`; mkdirSync(join(at, 'data'), { recursive: true }); assert.equal(spawnSync('bash', ['-c', `tar -C "${d}" -cf - . | zstd -q -o "${join(at, 'data', name)}"`]).status, 0); return name; };
	return { at, run, down, data, put, version: run('version').stdout.trim() };
}

test('data store: kept data comes back whole; no data for this code ends with 3; half-built data is refused', () => {
	const s = store();
	assert.match(s.version, /^[0-9a-f]{16}$/);
	assert.equal(s.run('restore', join(s.at, 'out')).status, 3, 'no release yet');
	const saved = s.run('save', s.data('tonight'));
	assert.equal(saved.status, 0, saved.stderr);
	assert.match(saved.stdout, new RegExp(`^site-data-\\d{8}T\\d{6}Z-${s.version}\\.tar\\.zst\\n$`), 'only the name');
	const back = s.run('restore', join(s.at, 'out'));
	assert.equal(back.status, 0, back.stderr);
	assert.equal(back.stdout, saved.stdout);
	assert.equal(readFileSync(join(s.at, 'out/packs/index.json'), 'utf8'), 'tonight');
	assert.equal(s.run('restore', join(s.at, 'out')).status, 1, 'never replaces a folder that is there');
	const half = s.data('half');
	writeFileSync(join(half, 'packs/index.json'), '');
	assert.equal(s.run('save', half).status, 1);
});

test('data store: the newest file wins, a broken one falls back to the one before, other code\'s data is not used', () => {
	const s = store();
	s.put('20260101T000000Z', s.version);
	const good = s.put('20260102T000000Z', s.version), broken = s.put('20260103T000000Z', s.version);
	s.put('20260104T000000Z', '0123456789abcdef');
	writeFileSync(join(s.at, 'data', broken), 'not a file');
	const r = s.run('restore', join(s.at, 'out'));
	assert.equal(r.status, 0, r.stderr);
	assert.equal(r.stdout.trim(), good);
	assert.equal(readFileSync(join(s.at, 'out/meta.json'), 'utf8'), '20260102T000000Z');
});

test('data store: the last four are kept', () => {
	const s = store();
	for (let d = 1; d <= 5; d++) s.put(`2026010${d}T000000Z`, s.version);
	assert.equal(s.run('save', s.data('new')).status, 0);
	const left = readdirSync(join(s.at, 'data')).sort();
	assert.equal(left.length, 4);
	assert.match(left[0], /20260103/);
});

test('data store: GitHub not answering is an error, never "build the data again"', () => {
	const s = store();
	s.put('20260101T000000Z', s.version);
	const r = s.down('restore', join(s.at, 'out'));
	assert.ok(r.status !== 0 && r.status !== 3, `status ${r.status}`);
	assert.ok(!existsSync(join(s.at, 'out')));
});
