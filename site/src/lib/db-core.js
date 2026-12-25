// Heavy DuckDB-WASM instantiation, dynamically imported by db.js only when SQL/Parquet is needed.
// Keeps @duckdb/duckdb-wasm and apache-arrow out of the initial map JS bundle.
import * as duckdb from '@duckdb/duckdb-wasm';
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

export async function createEngine(dataDir) {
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
	return { db, conn: await db.connect() };
}
