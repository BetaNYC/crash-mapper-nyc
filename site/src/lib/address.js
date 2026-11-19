// Address search against the City's address file (PAD), read in the browser by DuckDB.
// No geocoding service is called; nothing typed leaves the browser.
// streetKey() is the JavaScript twin of pipeline/build_addresses.py street_key(),
// which follows SLAM v2's normalize_address. Keep the three in step.

const SUFFIX = {
	STREET: 'ST', STR: 'ST', AVENUE: 'AVE', AV: 'AVE', BOULEVARD: 'BLVD', PLACE: 'PL', ROAD: 'RD',
	DRIVE: 'DR', LANE: 'LN', PLAZA: 'PLZ', PARKWAY: 'PKWY', SQUARE: 'SQ', TERRACE: 'TER', COURT: 'CT',
	SLIP: 'SLIP', BROADWAY: 'BROADWAY', HIGHWAY: 'HWY', EXPRESSWAY: 'EXPY'
};
const DIRS = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W' };
const BOROS = {
	MANHATTAN: '1', 'NEW YORK': '1', NY: '1', MN: '1', BRONX: '2', 'THE BRONX': '2', BX: '2',
	BROOKLYN: '3', BK: '3', QUEENS: '4', QN: '4', 'STATEN ISLAND': '5', SI: '5'
};
export const BORO_NAME = { 1: 'Manhattan', 2: 'Bronx', 3: 'Brooklyn', 4: 'Queens', 5: 'Staten Island' };

/** @param {string} s */
export function streetKey(s) {
	let t = (s || '').toUpperCase().replace(/[.,#']/g, ' ').replace(/\s+/g, ' ').trim();
	t = t.replace(/\b(\d+)(ST|ND|RD|TH)\b/g, '$1');
	return t
		.split(' ')
		.map((w) => {
			const d = DIRS[w] ?? w;
			return SUFFIX[d] ?? d;
		})
		.join(' ');
}

/**
 * "250 Broadway, Manhattan" -> { num: '250', key: 'BROADWAY', boro: '1' }
 * The street may be partly typed; it is matched as a prefix.
 * @param {string} text
 */
export function parse(text) {
	const [main, place = ''] = text.split(',');
	const m = /^\s*(\d+[A-Z]?(?:-\d+[A-Z]?)?)\s+(.+?)\s*$/i.exec(main || '');
	if (!m) return null;
	const key = streetKey(m[2]);
	if (key.length < 2) return null;
	const p = place.trim().toUpperCase().replace(/\s+NY$/, '');
	return { num: m[1].toUpperCase(), key, boro: BOROS[p] ?? null };
}

/** Smallest string greater than every string starting with `s`. */
function after(s) {
	return s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + 1);
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** SQL for up to `limit` matches. A range on skey lets DuckDB skip row groups. */
export function searchSQL(p, limit = 6) {
	return `SELECT label, boro, zip, lon, lat, borough, community_board, city_council
    FROM 'addresses.parquet'
    WHERE skey >= ${q(p.key)} AND skey < ${q(after(p.key))} AND num = ${q(p.num)}
    ${p.boro ? `AND boro = ${q(p.boro)}` : ''}
    ORDER BY skey = ${q(p.key)} DESC, length(skey), boro
    LIMIT ${limit}`;
}
