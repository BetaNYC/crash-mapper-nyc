// How each area reads in the "Or choose from the list" menu. The value stays the identifier
// (it is what the URL and the SQL use); only the words shown change.
import { BORO_NAME } from './address.js';

const BORO_CODE = { 1: 'MN', 2: 'BX', 3: 'BK', 4: 'QN', 5: 'SI' };
const BOROS = Object.values(BORO_NAME);

/**
 * @param {string} geo boundary type
 * @param {{ identifier: string, borough?: string }} p feature properties
 */
export function areaLabel(geo, p) {
	const id = String(p.identifier);
	if (geo === 'community_board') {
		// 101 → "Manhattan 1 (MN01)". Numbers above 18 (164, 226–228, 355, 356, 480–484, 595) are Joint Interest Areas (parks, airports), which have no board code.
		const boro = BORO_NAME[+id[0]];
		const n = +id.slice(1);
		if (!boro) return id;
		return n > 18 ? `${boro} Joint Interest Area (${id})` : `${boro} ${n} (${BORO_CODE[+id[0]]}${String(n).padStart(2, '0')})`;
	}
	if (geo === 'neighborhood' && p.borough) {
		// "Bay Terrace (Queens)" and "Bay Terrace (Staten Island)": some names repeat across boroughs.
		// A few names already end in their borough ("Bay Terrace, Staten Island"); drop it before adding.
		const name = BOROS.reduce((s, b) => s.replace(new RegExp(`,\\s*${b}$`), ''), id);
		return `${name} (${p.borough})`;
	}
	if (geo === 'intersection') return id.split('|')[0];
	return id;
}
