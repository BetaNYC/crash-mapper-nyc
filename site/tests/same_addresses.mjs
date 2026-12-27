// The same address answers: random house numbers and half-typed streets, asked of the site's search
// (src/lib/address.js) and of its old SQL. Run after same_numbers.mjs, which makes the answer key.
//   node tests/same_addresses.mjs [searches=600] [data folder=static/data]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { searchSQL } from './old/address-sql.js';
import { addressFile, parse, searchAddresses } from '../src/lib/address.js';
import { buildDir } from './sample.mjs';
import { unpack } from '../src/lib/core/packed.js';

const [, , count = '600', folder = 'static/data'] = process.argv, db = resolve('../data/cache/old-answers.duckdb');
const dir = mkdtempSync(join(tmpdir(), 'addr-'));
const ask = (questions) => { writeFileSync(join(dir, 'q.json'), JSON.stringify(questions)); return JSON.parse(execFileSync('uv', ['run', '-q', 'tests/old/answers.py', db, join(dir, 'q.json')], { encoding: 'utf8', maxBuffer: 2 ** 30 })); };
const files = new Map();
const file = (num) => { const f = addressFile(num); if (!files.has(f)) files.set(f, unpack(new Uint8Array(readFileSync(join(buildDir(folder), `${f}.bin`))))); return files.get(f); };

const [{ rows }] = ask([{ what: 'sample', sql: { rows: `SELECT label, borough FROM addresses USING SAMPLE ${+count} ROWS (reservoir, 7)` } }]);
const typed = rows.flatMap((r, i) => { const [num, ...street] = r.label.split(' '), name = street.join(' '); return [`${num} ${name.slice(0, 2 + (i % name.length))}${i % 5 ? '' : `, ${r.borough}`}`]; }).filter((t) => parse(t));
const was = ask(typed.map((t) => ({ what: 'address', sql: { rows: searchSQL(parse(t)) } })));
let bad = 0, tied = 0, found = 0;
typed.forEach((t, i) => {
	const p = parse(t), line = (r) => [r.label, r.boro, r.zip, r.lon, r.lat, r.borough, r.community_board, r.city_council].join('|');
	const old = was[i].rows, now = searchAddresses(file(p.num), p), all = searchAddresses(file(p.num), p, Infinity);
	found += now.length;
	if (old.map(line).sort().join('\n') === now.map(line).sort().join('\n')) return;
	// the old SQL left streets of the same length and borough in no fixed order; any of them is right
	const known = new Map(all.map((r) => [line(r), r])), rank = (r) => `${known.get(line(r))?.skey.length} ${r.boro}`;
	if (old.length === now.length && old.every((r) => known.has(line(r))) && old.map(rank).join() === now.map(rank).join()) return void tied++;
	bad++;
	if (bad < 6) console.log(t, '\n  was', old.map(line), '\n  now', now.map(line));
});
console.log(`${typed.length} searches, ${found} addresses, ${bad} differ, ${tied} the same but for a tie`);
process.exitCode = bad ? 1 : 0;
