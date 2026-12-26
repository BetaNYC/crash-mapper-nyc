// About and the page under it (#154). Unlike the map they are written out whole at build time, so they read without
// waiting for anything. Folders (about/index.html), so GitHub Pages serves them at /about/ and /about/changes/.
import { existsSync, readFileSync } from 'node:fs';

export const ssr = true;
export const trailingSlash = 'always';

/** The dates and releases in the text come from the data this site is built with. A build without data (the check on a
 * pull request) leaves them out. */
export function load() {
	const file = 'static/data/meta.json';
	if (!existsSync(file)) return { meta: null };
	const { min_month, max_date, intersections, boundaries } = JSON.parse(readFileSync(file, 'utf8'));
	return { meta: { min_month, max_date, intersections, boundaries } };
}
