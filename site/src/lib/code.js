/**
 * Load a page's own code. Its style file counts too: when only that fails, the builder's loader sends an event and
 * carries on, and the page would open bare. Here that is a failure like any other.
 * @template T @param {() => Promise<T>} load @returns {Promise<T>}
 */
export async function loadCode(load) {
	let bad = /** @type {any} */ (null);
	const listen = (/** @type {any} */ e) => (bad = e.payload ?? e);
	addEventListener('vite:preloadError', listen);
	try {
		const code = await load();
		if (bad || !code) throw bad ?? new Error('no code');
		return code;
	} finally { removeEventListener('vite:preloadError', listen); }
}
