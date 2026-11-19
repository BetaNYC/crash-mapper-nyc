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

/** @param {string} parquetPath path of crashes.parquet on this site */
export function connect(parquetPath = '/data/crashes.parquet') {
	if (ready) return ready;
	ready = (async () => {
		const bundle = await duckdb.selectBundle({
			mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
			eh: { mainModule: ehWasm, mainWorker: ehWorker }
		});
		const worker = new Worker(/** @type {string} */ (bundle.mainWorker));
		const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
		await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
		const url = new URL(parquetPath, location.href).href;
		await db.registerFileURL('crashes.parquet', url, duckdb.DuckDBDataProtocol.HTTP, false);
		// Address file: queried in place with HTTP range requests, never loaded whole (40 MB).
		const addr = new URL(parquetPath.replace('crashes.parquet', 'addresses.parquet'), location.href).href;
		await db.registerFileURL('addresses.parquet', addr, duckdb.DuckDBDataProtocol.HTTP, false);
		dbRef = db;
		const conn = await db.connect();
		// Load once into memory: every filter change is then a local query.
		await conn.query(`CREATE TABLE crashes_all_prod_v2 AS SELECT * FROM 'crashes.parquet'`);
		return conn;
	})();
	return ready;
}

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
	await dbRef.registerFileURL(name, new URL(path, location.href).href, duckdb.DuckDBDataProtocol.HTTP, false);
	await conn.query(`CREATE TABLE IF NOT EXISTS ${table} AS SELECT * FROM '${name}'`);
}
