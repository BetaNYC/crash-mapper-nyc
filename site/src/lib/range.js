// The dates and boundary types, for the words and the link.

/**
 * The month filter as whole days, for labels: YYYY-MM-01 to the end month's last day,
 * or to the newest crash in the data when that comes first.
 * @param {string} start YYYY-MM  @param {string} end YYYY-MM  @param {string} [maxDate] YYYY-MM-DD
 */
export function dayRange(start, end, maxDate = '') {
	if (!start || !end) return ['', ''];
	const last = new Date(Date.UTC(+end.slice(0, 4), +end.slice(5, 7), 0)).toISOString().slice(0, 10);
	return [`${start}-01`, maxDate && maxDate < last ? maxDate : last];
}

/** Boundary types, as constants/api.js `geos` (minus custom, which is a drawn area, not a boundary). */
export const GEOS = ['citywide', 'borough', 'community_board', 'city_council', 'neighborhood', 'nypd_precinct', 'assembly', 'senate', 'intersection'];
