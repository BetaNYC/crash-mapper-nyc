// The site's data files, each asked for once and kept for the visit. One store for the map and the charts.
import { createLoader } from '../core/load.js';
import { unpack } from '../core/packed.js';

const { loadAll } = createLoader();
/** What has arrived, by path, so a page can draw at once with what is already here. */
const here = new Map();
let folder = '/data/';
/** The site's data folder: asset('/data/'). */
export function setDataDir(/** @type {string} */ dataDir) { folder = dataDir; }

// Every night's build is in a folder of its own (packs/<build>/), and only meta.json says which one is out.
// A page reads meta.json once and stays with its build, so files of two nights can never be added up or
// joined. When a new night has gone out, the old folder is gone: that file fails, and the page says so.
const META = 'meta.json';
/** What a load throws when the page's build is no longer there. */
export class NewData extends Error {}
let tell = () => {};
/** Call `fn` when a file is missing because newer data came out. */
export function onNewData(/** @type {() => void} */ fn) { tell = fn; }
const isNew = (build) => fetch(folder + META, { cache: 'no-cache' }).then((r) => r.json()).then((m) => !!m.build && m.build !== build).catch(() => false);

/** 'totals/citywide.json' as it is; 'hurt/m/2026-11' is a pack (data/plan.js). */
const isPack = (path) => !/\.\w+$/.test(path);
const url = (path) => (path === META ? folder + META : `${folder}packs/${here.get(META).build}/${isPack(path) ? `${path}.bin` : path.split('/').map(encodeURIComponent).join('/')}`);
export const isHere = (path) => here.has(path);
/** Files already here, in order, or null when one is missing. */
export const peek = (/** @type {{ path: string }[]} */ files) => (files.every((f) => here.has(f.path)) ? files.map((f) => here.get(f.path)) : null);

/**
 * Load files. A file that fails is not kept, so asking again tries again.
 * @param {{ path: string, size?: number }[]} files
 * @param {(p: { done: number, total: number }) => void} [onProgress] bytes before gzip; total 0 = not known
 */
export async function get(files, onProgress) {
	const missing = files.filter((f) => !here.has(f.path));
	if (missing.length) {
		if (missing[0].path !== META) await getOne(META);
		try {
			const got = await loadAll(missing.map((f) => ({ url: url(f.path), size: f.size || 0, as: isPack(f.path) ? unpack : 'json',
				// never an old copy the browser kept: it would name a build that is gone
				...(f.path === META ? { init: { cache: 'no-cache' } } : {}) })), onProgress);
			missing.forEach((f, i) => here.set(f.path, got[i]));
		} catch (e) {
			if (!here.has(META) || !(await isNew(here.get(META).build))) throw e;
			tell();
			throw new NewData('new data came out', { cause: e });
		}
	}
	return files.map((f) => here.get(f.path));
}
export const getOne = async (/** @type {string} */ path) => (await get([{ path }]))[0];
export const getIndex = () => getOne(INDEX);
export const INDEX = 'index.json';
