// "Traffic summonses (NYPD)": moving-violation (B) summonses, every vehicle category, drawn on the
// crash map to compare by eye (#84). Noel's decisions (2026-12-06): every vehicle type; parking
// and summons can be on together, stacked, and both must stay readable; no correlation numbers.
//
// Data: data/packs/summons/ (pipeline/build_summons.py, then build_packs.py), one row per point, month,
// vehicle category, law and code, with the number of summonses. Points are whole numbers like the
// parking layer's, and each carries the crash map's own boundary ids.
//
// Drawn by the same overlay as illegal parking (overlay.svelte.js, thresholds in parking.js):
// a grid zoomed out, piles of chips zoomed in, 3D columns when tilted. Two things set the
// summonses apart from the parking reports, so the two read apart when both are on:
// - shape: a summons chip is a small square (a ticket), a parking report a round chip; tilted, a
//   summons column is square, a parking column round;
// - color: summons chips are colored by vehicle group (GROUPS below) with a dark outline, the
//   parking chips one blue with a white edge; zoomed out, summons circles are CHEKPEDS's marine;
// and when both are on, the two piles at one spot stand side by side (parking on the left,
// summonses on the right) instead of one hiding the other. Contrast is tested in
// tests/summons.test.mjs.
import { countList, monthSpan } from './parking.js';

/** Words for the codes (#122, pipeline/build_codes.py). 7 KB that only a summons card needs, so they come with the first
 * summonses, not with the map (#154). Without them a card shows the code alone, as for a code that has no words. */
let laws = /** @type {Record<string, Record<string, string | null>>} */ ({});
export const loadWords = () => import('./violation-codes.json', { with: { type: 'json' } }).then((m) => { laws = m.default.laws; }).catch((e) => console.error(e));


/** CHEKPEDS's marine, for the grid circles (which add up every vehicle type) and the switch: at
 * least 3:1 on every basemap fill (WCAG 2.2 SC 1.4.11), never one of the crash colors. */
export const SUMMONS_COLOR = '#105b63';
/** 3D fallback (a disc with no group): darker, the map's light brightens tops. */
export const DISC_COLOR = '#0b444a';
/** Grid circles: see-through fill, dark edge carries the contrast. */
export const CIRCLE_EDGE = '#062c30';

/**
 * Chip colors by vehicle group (Noel, 2026-12-06: chips like BikeStat's, colored by vehicle type).
 * Ten NYPD codes are too many colors to tell apart on a phone, so five groups, piled bottom up in
 * this order. BikeStat's approach (palettes.js set 8): bright fills with a dark outline that carries
 * the 3:1 contrast, and a dark rim on every 3D disc. Tested in tests/summons.test.mjs: every pair
 * apart (CIE76 deltaE >= 15) in normal vision, deuteranopia and protanopia, and apart from the crash
 * dots (red, orange, yellow) and the parking blue; none red, orange or yellow.
 * The "other" group is white: the codes NYPD does not define (MCL, ZZZ, DBIKE) and ATV.
 */
export const GROUPS = [
	{ key: 'car', label: 'Car or SUV', cats: ['CAR/SUV'], color: '#2fb3a2' },
	{ key: 'truck', label: 'Truck or bus', cats: ['TRUCK/BUS'], color: '#7b61ff' },
	{ key: 'bike', label: 'Bicycle', cats: ['BIKE'], color: '#50e8f8' },
	{ key: 'emob', label: 'E-bike, e-scooter or moped', cats: ['EBIKE', 'ESCOOTER', 'MOPED'], color: '#ff4fd8' },
	{ key: 'other', label: 'Other or unclear codes', cats: [], color: '#ffffff' }
];
export const GROUP_ORDER = GROUPS.map((g) => g.key);
/** The outline of every flat chip, and the rim of every 3D disc. */
export const EDGE = '#1b1b1b';
/** A category's group key; any code not listed is "other". */
export const groupOf = (c) => GROUPS.find((g) => g.cats.includes(c))?.key ?? 'other';
export const groupColor = (key) => GROUPS.find((g) => g.key === key)?.color ?? DISC_COLOR;
/** A row's counts by group, from its "CATEGORY: n; ..." list. */
export function groupCounts(cats) {
	const out = Object.fromEntries(GROUP_ORDER.map((k) => [k, 0]));
	for (const [c, k] of splitCounts(cats)) out[groupOf(c)] += k;
	return out;
}

/** The words for a point, everywhere it is shown (Noel, 2026-12-06; #84, corrected wording). */
export const POINT_NOTE = "NYPD's point for the block or corner, not the exact spot.";
export const RECORD_NOTE = 'A summons is an enforcement record, not a crash.';

/**
 * veh_category as NYPD writes it. NYPD's data dictionary (attached to 57p3-pdcj and bme5-7ty4)
 * lists ATV, BIKE, CAR/SUV, MOTORCYCLE, OTHER and TRUCK/BUS; the data also has EBIKE, ESCOOTER,
 * MOPED, MCL, DBIKE and ZZZ, which it does not define. The plain names are BetaNYC's reading of
 * a code that says what it is; a code with no reading we can support is shown as the code alone.
 */
export const CATEGORY_NAME = {
	'CAR/SUV': 'Car or SUV', 'TRUCK/BUS': 'Truck or bus', BIKE: 'Bicycle', EBIKE: 'E-bike',
	ESCOOTER: 'E-scooter', MOPED: 'Moped', ATV: 'ATV'
};
/** "Car or SUV (CAR/SUV)", or the code alone ("MCL"). */
export const categoryLabel = (c) => (CATEGORY_NAME[c] ? `${CATEGORY_NAME[c]} (${c})` : String(c));

/** The bike-type categories BikeStat maps (BetaNYC/bikestat), for the shortcut. */
export const BIKE_TYPES = ['BIKE', 'EBIKE', 'ESCOOTER', 'MOPED', 'DBIKE'];
export const BIKESTAT_URL = 'https://betanyc.github.io/bikestat/';

/** chg_law_cd: NYC Traffic Rules are "NYC" through 2024 and "NYCTRR" from 2024 on; one law here. */
export const NYC_RULES = ['NYC', 'NYCTRR'];
export const lawGroup = (law) => (NYC_RULES.includes(String(law ?? '').toUpperCase()) ? 'NYC' : law ?? '');
/** From the column description on NYC Open Data. */
export const LAW = { VTL: 'NYS Vehicle and Traffic Law', NYC: 'NYC Traffic Rules' };
export const lawName = (law) => LAW[lawGroup(law)] ?? (lawGroup(law) || 'law not given');
/** Where the words come from: NYPD publishes none, NYS DMV does (#122). */
export const WORDS_NOTE = 'Words for the codes: NYS DMV, matched by BetaNYC.';
/** The law in a card, short so the words fit; About has the full names (LAW). */
const LAW_SHORT = { VTL: 'State law', NYC: 'City rule' };
/** "Disobeyed traffic device (1110A, State law)", or with no match the code alone,
 * "4011AG (State law)". Never a guess. */
export function codeLabel(law, code) {
	const words = laws[lawGroup(law)]?.[code], short = LAW_SHORT[lawGroup(law)] ?? lawName(law);
	return words ? `${words} (${code}, ${short})` : `${code || '(no code)'} (${short})`;
}
/** Every law and code on the map for About: [{ name, rows: [[code, words or null]] }], the ones whose code
 * or words hold `find`, biggest law first. */
export function codeList(codes, find = '') {
	const f = find.trim().toLowerCase();
	return Object.entries(codes.laws)
		.map(([law, codes]) => ({ name: lawName(law), rows: Object.entries(codes)
			.filter(([c, w]) => `${c} ${w ?? ''}`.toLowerCase().includes(f))
			.sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })) }))
		.filter((l) => l.rows.length)
		.sort((a, b) => b.rows.length - a.rows.length);
}
/** What a pile's card lists, from its rows: "CATEGORY: n; ..." and "LAW|CODE: n; ...", biggest first, with
 * NYC and NYCTRR as one law. */
export function summonsWords(rows) {
	const cats = new Map(), codes = new Map();
	for (const { kind: [cat, law, code], n } of rows) {
		const key = `${NYC_RULES.includes(law) ? 'NYC' : law}|${code}`;
		cats.set(cat, (cats.get(cat) ?? 0) + n);
		codes.set(key, (codes.get(key) ?? 0) + n);
	}
	return { cats: countList(cats), codes: countList(codes) };
}

/** Categories to switch off so only `on` stay on. */
export const onlyThese = (all, on) => all.filter((c) => !on.includes(c));

/** "CAR/SUV: 3; BIKE: 1" -> [['CAR/SUV', 3], ['BIKE', 1]]. */
export function splitCounts(s) {
	return String(s ?? '').split('; ').filter(Boolean).map((x) => {
		const i = x.lastIndexOf(': ');
		return [x.slice(0, i), Number(x.slice(i + 2))];
	});
}

/** The card for one point: plain lists, no score. `topCodes` caps the code list. */
export function card(r, topCodes = 8) {
	const codes = splitCounts(r.codes);
	return {
		title: 'Traffic summonses (NYPD)',
		line: `${r.n.toLocaleString('en-US')} summons${r.n === 1 ? '' : 'es'} at this point, ${monthSpan(r.first, r.last)}`,
		cats: splitCounts(r.cats).map(([c, k]) => `${categoryLabel(c)}: ${k.toLocaleString('en-US')}`),
		codes: codes.slice(0, topCodes).map(([lc, k]) => {
			const [law, code] = lc.split('|');
			return `${codeLabel(law, code)}: ${k.toLocaleString('en-US')}`;
		}),
		more: Math.max(0, codes.length - topCodes),
		notes: [POINT_NOTE, RECORD_NOTE]
	};
}

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The desktop popup, from card(). */
export function popupHTML(r) {
	const c = card(r);
	const li = (xs) => xs.map((x) => `<li>${esc(x)}</li>`).join('');
	return `<div class="pop pk sm"><h4>${esc(c.title)}</h4><p>${esc(c.line)}</p>
		<h4>By vehicle type</h4><ul>${li(c.cats)}</ul>
		<h4>Top violation codes</h4><ul>${li(c.codes)}</ul>${c.more ? `<p class="pk-note">and ${c.more} more code${c.more === 1 ? '' : 's'}</p>` : ''}
		<p class="pk-note">${esc(POINT_NOTE)} ${esc(RECORD_NOTE)} Source: NYPD via NYC Open Data, modified by BetaNYC. ${WORDS_NOTE}</p></div>`;
}

const ymInt = (s) => +s.replace('-', '');
const ymMonths = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(5) - +a.slice(5) + 1;
/** The plain-language line under the switch, with the dates the data covers. */
export function statusLine({ mode, total, shown, firstMonth, lastMonth, gone = [], startDate, endDate, capNote }) {
	const span = monthSpan(ymInt(firstMonth), ymInt(lastMonth));
	if (endDate < firstMonth || startDate > lastMonth) return `Summons data covers ${span}. Pick dates in that range to see summonses.`;
	const n = total.toLocaleString('en-US');
	// months NYPD has put in neither of its files, after a new year (#136): never "no summonses"
	const holes = gone.filter((m) => m >= startDate && m <= endDate);
	const skips = holes.length ? `NYPD has not published ${monthSpan(ymInt(holes[0]), ymInt(holes[holes.length - 1]))} yet` : '';
	if (holes.length === ymMonths(startDate, endDate)) return `${skips}, so no summonses show for these dates.`;
	const covers = [startDate < firstMonth || endDate > lastMonth ? `summons data covers ${span}` : '', skips].filter(Boolean).join('; ');
	const part = covers ? ` (${covers})` : '';
	if (!total) return `No summonses for these dates, area and vehicle types${part}.`;
	if (mode === 'grid') return `${n} summonses${part}. Circles add up the summonses nearby; zoom in to see each pile.`;
	if (mode === 'dense') return `${n} summonses${part}. Too many to pile up here (${shown.toLocaleString('en-US')} points in view), so circles add them up. Zoom in more, or pick fewer months.`;
	return `${n} summonses${part}. Each square is one summons, colored by vehicle type; a pile stops at ${capNote}, its colors in proportion, with the total above. Tilted, each column is as tall as its count, on one height scale shared with the other layers.`;
}
