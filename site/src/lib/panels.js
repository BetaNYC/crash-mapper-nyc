// Full-screen map and panels that fold away (Noel, 2026-12-06, #102: on a phone the layer legend
// and the stats bar took too much of the map). Three panels cover the map: Map Options (the right
// sidebar on a desktop, the Map Options button on a phone), the stats bar along the bottom, and
// the layer legend card. Each folds on its own; "Full-screen map" hides all three at once and
// brings them back as they were.
//
// The share link keeps it, like every other view setting (+page.svelte writeHash): `full=true`
// for a full-screen map, `hide=options,stats,legend` for the panels folded on their own. Only
// what differs from the default is written, so an ordinary link stays as it was. On a phone (or a
// screen under SHORT_PX tall) the legend starts folded (a small "Legend" button), so a phone never
// writes `legend` into `hide`.

/** A screen shorter than this (a phone turned sideways) counts as a phone for the legend. */
export const SHORT_PX = 500;

export const PANELS = /** @type {const} */ (['options', 'stats', 'legend']);

/** @typedef {{ full: boolean, options: boolean, stats: boolean, legend: boolean }} Panels  true = open */

/** The defaults: everything open, except the legend on a phone. */
export const defaults = (phone = false) => ({ full: false, options: true, stats: true, legend: !phone });

/**
 * Panels from a link's keys.
 * @param {URLSearchParams} q
 * @returns {Panels}
 */
export function readPanels(q, phone = false) {
	const hide = String(q.get('hide') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
	const d = defaults(phone);
	return { full: q.get('full') === 'true', options: d.options && !hide.includes('options'),
		stats: d.stats && !hide.includes('stats'), legend: d.legend && !hide.includes('legend') };
}

/**
 * Write the panels into a link's keys (only what differs from the defaults).
 * @param {URLSearchParams} q
 * @param {Panels} p
 */
export function writePanels(q, p, phone = false) {
	q.delete('full'); q.delete('hide');
	if (p.full) q.set('full', 'true');
	const d = defaults(phone);
	const hide = PANELS.filter((k) => d[k] && !p[k]);
	if (hide.length) q.set('hide', hide.join(','));
	return q;
}

/** Is a panel on screen? Full screen hides every one. */
export const shown = (p, k) => !p.full && p[k];
