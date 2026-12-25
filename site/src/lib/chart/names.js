// Area names on the chart pages: the key each area is stored and shared under, and the words
// shown for it. Kept free of imports that need a browser, so the tests can load it in Node.

import { areaLabel } from '../areas.js';
import { BORO_NAME } from '../address.js';

/** Borough of a community board, from its first digit (101 Manhattan ... 595 Staten Island). */
const CB_BORO = (id) => `CASE LEFT(${id}, 1) WHEN '1' THEN 'Manhattan' WHEN '2' THEN 'Bronx'
      WHEN '3' THEN 'Brooklyn' WHEN '4' THEN 'Queens' WHEN '5' THEN 'Staten Island' END`;

/** Borough of an NYPD precinct, from its number (Manhattan 1-34, Bronx 40-52, Brooklyn 60-94,
 * Queens 100-116, Staten Island 120-123; the 116th opened in 2025 and is in NYC Planning's 26c lines, #82). */
const PCT_BORO = (n) => `CASE WHEN ${n} <= 34 THEN 'Manhattan' WHEN ${n} <= 52 THEN 'Bronx'
      WHEN ${n} <= 94 THEN 'Brooklyn' WHEN ${n} <= 116 THEN 'Queens' ELSE 'Staten Island' END`;

/** Precinct borough in JS, the same ranges as PCT_BORO. */
export function precinctBorough(n) {
	return n <= 34 ? 'Manhattan' : n <= 52 ? 'Bronx' : n <= 94 ? 'Brooklyn' : n <= 116 ? 'Queens' : 'Staten Island';
}

/**
 * sqlNameField: the area's key in the charts and in shared links ("Queens, Community Board 401").
 * CHANGED: the original takes the borough from NYPD's borough field on each crash. A few crashes
 * carry the wrong borough for their board or precinct, which split one area into two (board 401
 * showed as "Queens" and "Bronx", #47). The borough now comes from the area's own number.
 */
export function nameField(geo) {
	const prefix = { community_board: 'Community Board', city_council: 'City Council', assembly: 'Assembly District',
		senate: 'Senate District', nypd_precinct: 'NYPD Precinct' }[geo] ?? '';
	const id = `CAST(CAST(${geo} AS INTEGER) AS VARCHAR)`;
	if (geo === 'community_board') return `CONCAT(${CB_BORO(id)}, ', ${prefix} ', ${id})`;
	if (geo === 'nypd_precinct') return `CONCAT(${PCT_BORO(`CAST(${geo} AS INTEGER)`)}, ', ${prefix} ', ${id})`;
	if (geo === 'borough') return 'borough'; // already 'Manhattan', 'Staten Island'
	if (geo === 'intersection') return 'intersection'; // already "BOROUGH, NAME|id" (sqlIntersection)
	if (prefix) return `CONCAT('${prefix}', ' ', ${id})`;
	return geo;
}

/**
 * The key a link should have used. Links made before #47 can name a split-off area such as
 * "Bronx, Community Board 401"; this gives "Queens, Community Board 401". A bare number ("22") gets
 * its full name ("City Council 22"). Other keys pass through.
 */
export function canonicalKey(geo, key) {
	const prefix = { city_council: 'City Council', assembly: 'Assembly District', senate: 'Senate District' }[geo];
	if (prefix && /^\d+$/.test(key)) return `${prefix} ${+key}`;
	if (!key || (geo !== 'community_board' && geo !== 'nypd_precinct')) return key;
	const n = String(key).match(/(\d+)$/)?.[1];
	if (!n) return key;
	if (geo === 'community_board') return BORO_NAME[+n[0]] ? `${BORO_NAME[+n[0]]}, Community Board ${n}` : key;
	return `${precinctBorough(+n)}, NYPD Precinct ${n}`;
}

/** The words shown for an area: the same labels as the map's menus where the map has them. */
export function label(geo, key) {
	if (!key) return key;
	const s = String(key);
	if (geo === 'intersection') return s.split('|')[0];
	const n = s.match(/(\d+)$/)?.[1];
	if (geo === 'community_board' && n) return areaLabel('community_board', { identifier: n }); // "Queens 1 (QN01)"
	if (geo === 'nypd_precinct' && n) return `Precinct ${n} (${precinctBorough(+n)})`;
	return s;
}

const TYPE = {
	borough: ['borough', 'boroughs'], community_board: ['community board', 'community boards'],
	city_council: ['City Council district', 'City Council districts'], assembly: ['Assembly district', 'Assembly districts'],
	senate: ['State Senate district', 'State Senate districts'], neighborhood: ['neighborhood', 'neighborhoods'],
	nypd_precinct: ['NYPD precinct', 'NYPD precincts'], intersection: ['intersection', 'intersections']
};
/** "community board" / "community boards", for prompts and the search box. */
export const typeName = (geo, plural = false) =>
	(TYPE[geo] ?? [geo.replace(/_/g, ' '), `${geo.replace(/_/g, ' ')}s`])[plural ? 1 : 0];
/** "Select a community board", "Select an intersection". */
export const selectPrompt = (geo) => {
	const t = typeName(geo);
	return `Select ${/^([aeiou]|NYPD)/i.test(t) ? 'an' : 'a'} ${t}`;
};

const BORO_CODE = { Manhattan: 'mn', Bronx: 'bx', Brooklyn: 'bk', Queens: 'qn', 'Staten Island': 'si' };
const ordinal = (n) => {
	const k = +n % 100;
	return `${n}${k >= 11 && k <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[+n % 10] ?? 'th')}`;
};

/**
 * Everything a person might type for an area (#50), lower case: its label, its full name and the
 * usual short forms ("District 22", "CD22", "AD 36", "SD 12", "114th Precinct", "Queens CB 1",
 * "QN1"). Parts are joined with " | " so a search cannot match across two of them.
 */
export function searchText(geo, key) {
	const s = String(key);
	// An intersection's key ends in "|<id>"; that number is not something to search on.
	const out = geo === 'intersection' ? [label(geo, key)] : [label(geo, key), s];
	const n = s.match(/(\d+)$/)?.[1];
	if (n && geo === 'city_council') out.push(`district ${n}`, `council district ${n}`, `cd${n}`, `cd ${n}`);
	if (n && geo === 'assembly') out.push(`ad${n}`, `ad ${n}`, `assembly ${n}`);
	if (n && geo === 'senate') out.push(`sd${n}`, `sd ${n}`, `senate ${n}`, `state senate ${n}`);
	if (n && geo === 'nypd_precinct') out.push(`${ordinal(n)} precinct`, `${ordinal(n)}`, `pct ${n}`, `${n} pct`);
	if (n && geo === 'community_board' && +n.slice(1) <= 18) {
		const b = BORO_NAME[+n[0]], k = +n.slice(1), c = BORO_CODE[b];
		out.push(`${b} cb ${k}`, `${b} cb${k}`, `${b} community board ${k}`, `${c}${k}`, `${c} ${k}`);
	}
	if (geo === 'borough') out.push(BORO_CODE[s] ?? '', s === 'Bronx' ? 'the bronx' : '');
	return out.filter(Boolean).join(' | ').toLowerCase();
}

/** Does the search term start a word in the area's searchText? ("1st precinct" finds the 1st,
 * not the 41st; "401" finds board 401.) */
export function matches(geo, key, term) {
	const t = term.trim().toLowerCase();
	if (!t) return true;
	const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`(^|[^a-z0-9])${esc}`).test(searchText(geo, key));
}

// Street words as the intersection names write them (BLVD, AVE, E 138 ST), so "Bruckner
// Boulevard" and "East 138th" find them. Applied to both the name and what was typed.
const STREET_WORDS = { avenue: 'ave', street: 'st', boulevard: 'blvd', parkway: 'pkwy', road: 'rd', place: 'pl',
	east: 'e', west: 'w', north: 'n', south: 's', and: '&' };
const norm = (s) => String(s).toLowerCase()
	.replace(/\b(\d+)(st|nd|rd|th)\b/g, '$1')
	.replace(/\b[a-z]+\b/g, (w) => STREET_WORDS[w] ?? w);

/**
 * The map's area lists (#66). 2: what was typed appears as written ("queens blvd" in
 * "QUEENS BLVD & 63 DR"); 1: every word typed starts a word somewhere ("bruckner longwood");
 * 0: no match. The list shows the best rank found, so "Queens Blvd" is not drowned by every
 * Queens intersection on some other boulevard.
 */
export function listMatches(geo, id, shown, term) {
	const typed = String(term).toLowerCase().split(/\s+/).filter(Boolean);
	if (!typed.length) return 1;
	const text = norm(`${shown} | ${searchText(geo, id)}`);
	const pat = (t) => {
		const w = norm(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		// "1st" means the number 1, not 10 or 114; a bare "11" still finds 114 as you type.
		return `${w}${/^\d+(st|nd|rd|th)$/.test(t) ? '(?![0-9])' : ''}`;
	};
	if (new RegExp(`(^|[^a-z0-9])${typed.map(pat).join(' ')}`).test(text)) return 2;
	return typed.every((t) => new RegExp(`(^|[^a-z0-9])${pat(t)}`).test(text)) ? 1 : 0;
}

/**
 * The two picks after a click on `key` (#48). Clicking a picked area removes it; with both picks
 * full, a third area replaces the second (it used to do nothing).
 * @returns {{ primary: string, secondary: string }}
 */
export function nextPicks(primary, secondary, key) {
	if (key === primary) return { primary: '', secondary };
	if (key === secondary) return { primary, secondary: '' };
	if (!primary) return { primary: key, secondary };
	return { primary, secondary: key };
}

// #108: what the two area picks do on each chart page (a tester asked why "Up to Two" shows on all of them).
const AREA_HINTS = {
	trend: 'Each area gets its own line on the chart.',
	compare: 'Each area gets its own before-and-after block.',
	vehicle: 'Each area gets its own vehicle counts.',
	rank: 'Each area shows its 20 worst intersections. Then open Trend or Compare to see the areas side by side.'
};
export const areaHint = (view, geo = '') => (view === 'rank' && geo === 'intersection' ? 'Picks are outlined in the cards. Then open Trend or Compare to see them side by side.' : AREA_HINTS[view] ?? '');
