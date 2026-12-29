// Address search against the City's address file (PAD), cut into small files by house number
// (pipeline/build_packs.py). No geocoding service is called; nothing typed leaves the browser.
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

/** An address as the search field and the link say it: "250 BROADWAY, Manhattan". */
export const addressName = (/** @type {{ label: string, boro: string }} */ r) => `${r.label}, ${BORO_NAME[r.boro]}`;

/** Which address file a house number is in: the twin of bucket() in pipeline/build_packs.py. */
export function addressFile(/** @type {string} */ num) {
	let h = 0;
	for (const c of num) h = (h * 31 + /** @type {number} */ (c.codePointAt(0))) % 4294967296;
	return `address/${(h % 1024).toString(16).padStart(3, '0')}`;
}

/** The house number, as soon as it is typed whole ("250 "), so its file can start to load. */
export const typedNumber = (/** @type {string} */ text) => /^\s*(\d+[A-Z]?(?:-\d+[A-Z]?)?)\s/i.exec(text)?.[1].toUpperCase() ?? '';

/**
 * Up to `limit` addresses for parse()'s answer: the street as typed first, then the shortest names.
 * @param {any} file the number's address file, unpacked @param {{ num: string, key: string, boro: string | null }} p
 */
export function searchAddresses(file, p, limit = 6) {
	const { n, street, place, lon, lat } = file.columns, { nums, streets, places } = file.meta;
	const at = nums.indexOf(p.num);
	if (at < 0) return [];
	let start = 0;
	for (let i = 0; i < at; i++) start += n[i];
	const out = [];
	for (let i = start; i < start + n[at]; i++) {
		const [skey, name] = streets[street[i]], [boro, zip, borough, community_board, city_council] = places[place[i]];
		if (skey.startsWith(p.key) && (!p.boro || boro === p.boro))
			out.push({ skey, label: `${p.num} ${name || skey}`, boro, zip, lon: lon[i] / 1e6, lat: lat[i] / 1e6, borough, community_board, city_council });
	}
	return out.sort((a, b) => Number(b.skey === p.key) - Number(a.skey === p.key) || a.skey.length - b.skey.length || +a.boro - +b.boro).slice(0, limit);
}

/** The one address a link names (#159): the whole street and the borough must match, so a link shows no address the City does not have. */
export const findAddress = (/** @type {any} */ file, /** @type {NonNullable<ReturnType<typeof parse>>} */ p) =>
	(p.boro ? searchAddresses(file, p, Infinity).find((r) => r.skey === p.key) : undefined);
