// #107: the Filter by Boundary combobox's logic, kept out of the component so node can test it.
import { listMatches, selectPrompt } from './chart/names.js';

/** The areas that best match what was typed (#66's ranking): whole phrase first, else every word. */
export function areaHits(geo, areas, term) {
	if (!String(term).trim()) return areas;
	const ranked = areas.map((a) => [a, listMatches(geo, a.id, a.label, term)]);
	const best = Math.max(0, ...ranked.map(([, r]) => r));
	return best ? ranked.filter(([, r]) => r === best).map(([a]) => a) : [];
}

/** The list: while typing, only the matches; with the field empty, "All" (un-pick) first. */
export const areaOptions = (geo, areas, term) =>
	(String(term).trim() ? areaHits(geo, areas, term) : [{ id: '', label: 'All' }, ...areas]);

/** The picked area's label, or '' when nothing (or something not in the list) is picked. */
export const areaText = (areas, id) => (id ? areas.find((a) => String(a.id) === String(id))?.label ?? '' : '');

/** The next highlighted option for a key; -1 is none. Arrows wrap. Home/End stay with the text caret. */
export function moveIndex(i, key, n) {
	if (!n) return -1;
	if (key === 'ArrowDown') return i < 0 || i >= n - 1 ? 0 : i + 1;
	if (key === 'ArrowUp') return i <= 0 ? n - 1 : i - 1;
	return i;
}

/** The field's label, "Type or pick a community board": the cue stays after an area is picked. */
export const pickPrompt = (geo) => selectPrompt(geo).replace(/^Select/, 'Type or pick');

/** The live region's words while typing: "14 of 500 match", or "No matches". */
export const countText = (n, total) => (n ? `${n} of ${total} match` : 'No matches');
