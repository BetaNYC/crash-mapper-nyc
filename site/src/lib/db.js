// DuckDB in the browser, reading the crashes Parquet file. This replaces the CARTO SQL API.
// Setup follows the duckdb-wasm README's Vite recipe (manual bundles via ?url imports).
import * as duckdb from '@duckdb/duckdb-wasm';
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

/** @type {Promise<import('@duckdb/duckdb-wasm').AsyncDuckDBConnection> | null} */
let ready = null;
/** @type {import('@duckdb/duckdb-wasm').AsyncDuckDB} */
let dbRef;

/** @param {string} dataDir the site's data folder (asset('/data/')), for addresses.parquet */
export function connect(dataDir = '/data/') {
	if (ready) return ready;
	ready = (async () => {
		const bundle = await duckdb.selectBundle({
			mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
			eh: { mainModule: ehWasm, mainWorker: ehWorker }
		});
		const worker = new Worker(/** @type {string} */ (bundle.mainWorker));
		const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
		await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
		// Address file: queried in place with HTTP range requests, never loaded whole (40 MB).
		const addr = new URL(`${dataDir}addresses.parquet`, location.href).href;
		await db.registerFileURL('addresses.parquet', addr, duckdb.DuckDBDataProtocol.HTTP, false);
		dbRef = db;
		return db.connect();
	})();
	return ready;
}

/**
 * Download a whole Parquet file and hand DuckDB the bytes. GitHub Pages sends .parquet files
 * gzip-compressed, so its Content-Length is the compressed size; DuckDB's HTTP reader trusts that
 * size and reads the footer from the wrong place ("too small to be a Parquet file"), which broke
 * the chart pages' custom area (all years at once). fetch() undoes the gzip, so the bytes are right.
 * Used for files that are loaded into a table whole anyway.
 */
async function registerWhole(name, path) {
	const res = await fetch(new URL(path, location.href).href);
	if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
	await dbRef.registerFileBuffer(name, new Uint8Array(await res.arrayBuffer()));
}

// The crashes come one file per year (data/crashes/2012.parquet ...), about 4-10 MB each. Each
// year is loaded into memory the first time the date filter reaches it; after that every filter
// change is a local query. The full history (2012 on) is ~100 MB, too much to load up front.
const loaded = new Set();
let chain = Promise.resolve();
let version = 0;

/** Make sure crashes_all_prod_v2 holds these years. Calls queue up, so a year loads once. */
export function loadYears(dataDir, years) {
	chain = chain.then(async () => {
		const todo = years.filter((y) => !loaded.has(y));
		if (!todo.length) return;
		const conn = await connect(dataDir);
		const names = [];
		await Promise.all(todo.map(async (y) => {
			const name = `crashes-${y}.parquet`;
			await registerWhole(name, `${dataDir}crashes/${y}.parquet`);
			names.push(`'${name}'`);
		}));
		const src = `SELECT * FROM read_parquet([${names.join(',')}])`;
		await conn.query(loaded.size ? `INSERT INTO crashes_all_prod_v2 ${src}` : `CREATE TABLE crashes_all_prod_v2 AS ${src}`);
		for (const n of names) await dbRef.dropFile(n.slice(1, -1)); // the table holds the rows now
		for (const y of todo) loaded.add(y);
		version++;
	});
	return chain;
}

/** Changes each time more years load (custom.js uses it to redo a drawn area). */
export const loadedVersion = () => version;

/** Years from "YYYY-MM" to "YYYY-MM", inclusive. */
export const yearsBetween = (s, e) => {
	const out = [];
	for (let y = +s.slice(0, 4); y <= +e.slice(0, 4); y++) out.push(y);
	return out;
};

/** Run SQL, return plain objects (BigInt turned into Number). */
export async function query(sql) {
	const conn = await connect();
	// DuckDB sums integers into HUGEINT, which Arrow hands back as typed arrays that MapLibre's
	// worker cannot copy. Cast every SUM(...) AS name to DOUBLE.
	sql = sql.replace(/SUM\(([\s\S]*?)\) AS (\w+)/g, 'CAST(SUM($1) AS DOUBLE) AS $2');
	const t = await conn.query(sql);
	return t.toArray().map((r) => {
		const o = r.toJSON();
		for (const k in o) if (typeof o[k] === 'bigint') o[k] = Number(o[k]);
		return o;
	});
}

/** Load another Parquet file from the site into its own table (e.g. chart.parquet for the charts). */
export async function registerExtra(name, path, table) {
	const conn = await connect();
	await registerWhole(name, path);
	await conn.query(`CREATE TABLE IF NOT EXISTS ${table} AS SELECT * FROM '${name}'`);
	await dbRef.dropFile(name);
}

// Illegal parking complaints (#36): one file per month (data/parking/YYYY-MM.parquet, 20-380 KB),
// loaded into the table `parking` only when the switch is on, and only the months the date filter
// covers. Same queue as the crashes, so a month loads once.
const parkingLoaded = new Set();
let parkingVersion = 0;

/** Make sure the table `parking` holds these months ("YYYY-MM"). */
export function loadParking(dataDir, months) {
	chain = chain.then(async () => {
		const todo = months.filter((m) => !parkingLoaded.has(m));
		if (!todo.length) return;
		const conn = await connect(dataDir);
		const names = todo.map((m) => `parking-${m}.parquet`);
		await Promise.all(todo.map((m, i) => registerWhole(names[i], `${dataDir}parking/${m}.parquet`)));
		const src = `SELECT * FROM read_parquet([${names.map((n) => `'${n}'`).join(',')}])`;
		await conn.query(parkingLoaded.size ? `INSERT INTO parking ${src}` : `CREATE TABLE parking AS ${src}`);
		for (const n of names) await dbRef.dropFile(n);
		for (const m of todo) parkingLoaded.add(m);
		parkingVersion++;
	});
	return chain;
}

/** Changes each time more parking months load (custom.js redoes a drawn area then). */
export const parkingLoadedVersion = () => parkingVersion;
