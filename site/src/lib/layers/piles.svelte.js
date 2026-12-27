// The three layers drawn as circles and piles: illegal parking (311, #36), injury disks, and traffic summonses
// (NYPD, #84). One engine draws them all (overlay.svelte.js; thresholds and why: parking.js). All can be on at
// once; their piles then stand side by side, parking on the left, summonses on the right.
import { openInjuries, openParking, openSummons } from '../data/ask.js';
import { getOne } from '../data/store.js';
import * as IJ from '../injuries.js';
import * as P from '../parking.js';
import * as SM from '../summons.js';
import { pkHTML } from '../ui/popups.js';
import { createOverlay } from './overlay.svelte.js';

/**
 * @param {any} dep what the engine asks of the page (overlay.svelte.js), less `others`, `onCard` and `onToggle`
 * @param {{ onCard: (kind: string, r: any) => void, onToggle: (kind: string, on: boolean) => void, months: () => [string, string] }} page
 * @returns {{ pk: any, sm: any, ij: any, all: any[] }}
 */
export function createPiles(dep, { onCard, onToggle, months }) {
	const all = /** @type {any[]} */ ([]);
	const deps = (kind) => ({ ...dep, others: () => all.filter((o) => o.cfg.key !== kind), onCard: (r) => onCard(kind, r), onToggle: () => onToggle(kind, all.find((o) => o.cfg.key === kind).s.on) });
	const pk = createOverlay({
		key: 'pk', label: 'Illegal parking reports (311)', shape: 'circle', side: -1,
		color: P.PARKING_COLOR, edge: P.PARKING_EDGE, disc: P.DISC_COLOR, circleEdge: P.CIRCLE_EDGE,
		meta: () => getOne('parking/meta.json'), types: (m) => m.descriptors.map((d) => d.descriptor),
		open: openParking, line: P.statusLine, popup: (r) => pkHTML(r), stats: '__crashmapperParking',
		failText: 'Illegal parking reports could not load.', busyText: 'Loading illegal parking reports…'
	}, deps('pk'));
	const sm = createOverlay({
		key: 'sm', label: 'Traffic summonses (NYPD)', shape: 'square', side: 1,
		color: SM.SUMMONS_COLOR, edge: SM.EDGE, disc: SM.DISC_COLOR, circleEdge: SM.CIRCLE_EDGE,
		meta: () => getOne('summons/meta.json'), types: (m) => m.categories.map((c) => c.category),
		open: openSummons, line: SM.statusLine, popup: SM.popupHTML, stats: '__crashmapperSummons',
		failText: 'Traffic summonses could not load.', busyText: 'Loading traffic summonses…',
		groups: { order: SM.GROUP_ORDER, color: SM.groupColor, rowGroups: (r) => SM.groupCounts(r.cats) }
	}, deps('sm'));
	// Noel, 2026-12-06: one disk per person hurt or killed, at the crash point, beside the summons pile.
	// It counts the crash files the map already loaded.
	const ij = createOverlay({
		key: 'ij', label: 'Injuries and deaths as disks', shape: 'disk', side: 0, extraR: IJ.EXTRA_R,
		color: IJ.INJ_COLOR, edge: IJ.EDGE, disc: IJ.INJ_COLOR, circleEdge: IJ.CIRCLE_EDGE,
		types: () => [], meta: () => IJ.metaFor(...months()), open: openInjuries, line: IJ.statusLine, popup: IJ.popupHTML, stats: '__crashmapperInjuries',
		failText: 'Injury disks could not load.', busyText: 'Loading the disks…',
		groups: { order: IJ.GROUP_ORDER, color: IJ.groupColor, chip: IJ.chipStyle, rowGroups: IJ.rowGroups }
	}, deps('ij'));
	all.push(pk, ij, sm);
	return { pk, sm, ij, all };
}

/** The nearest pile under a click, of any layer (side-by-side piles are 11 px apart), or undefined. */
export const nearest = (all, e) => all.map((o) => ({ o, d: o.distance(e) })).filter((x) => x.d < Infinity).sort((a, b) => a.d - b.d)[0]?.o;
