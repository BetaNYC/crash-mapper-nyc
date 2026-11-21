// The words about the 500 intersections (#65), filled in from the list's own metadata
// (data/reference/boundaries_wkb/nyc_highcrash_intersections.json, copied into meta.json by
// pipeline/build.py as `intersections`), so they change by themselves at each rebuild (#64).
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
	'September', 'October', 'November', 'December'];

/** "2024-11-01" -> "November 2024" */
export const monthYear = (d) => `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
/** "2026-11-20" -> "November 20, 2026" */
export const longDate = (d) => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;

/** The pieces every sentence uses, or null before the metadata has loaded. */
export function ixWords(m) {
	if (!m?.window_start || !m?.window_end || !m?.built) return null;
	return {
		start: monthYear(m.window_start),
		end: monthYear(m.window_end),
		built: longDate(m.built),
		next: `${MONTHS[+m.built.slice(5, 7) - 1]} ${+m.built.slice(0, 4) + 1}`, // rebuilt every year (#64, #83)
		release: m.lion_release,
		corners: m.corners
	};
}
