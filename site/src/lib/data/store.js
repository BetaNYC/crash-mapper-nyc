// The site's data files, each asked for once and kept for the visit. One store for the map and the charts.
import { createLoader } from '../core/load.js';
import { unpack } from '../core/packed.js';

const { loadAll } = createLoader();
/** What has arrived, by path, so a page can draw at once with what is already here. */
const here = new Map();
let folder = '/data/';
/** The site's data folder: asset('/data/'). */
export function setDataDir(/** @type {string} */ dataDir) { folder = dataDir; }

/** 'packs/totals/citywide.json' as it is; 'hurt/m/2026-11' is a pack (data/plan.js). */
const isPack = (path) => !/\.\w+$/.test(path);
const url = (path) => folder + (isPack(path) ? `packs/${path}.bin` : path.split('/').map(encodeURIComponent).join('/'));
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
		const got = await loadAll(missing.map((f) => ({ url: url(f.path), size: f.size || 0, as: isPack(f.path) ? unpack : 'json' })), onProgress);
		missing.forEach((f, i) => here.set(f.path, got[i]));
	}
	return files.map((f) => here.get(f.path));
}
export const getOne = async (/** @type {string} */ path) => (await get([{ path }]))[0];
export const getIndex = () => getOne(INDEX);
export const INDEX = 'packs/index.json';
