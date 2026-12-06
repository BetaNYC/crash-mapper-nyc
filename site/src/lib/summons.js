// "Traffic summonses (NYPD)": moving-violation (B) summonses, every vehicle category, drawn on the
// crash map to compare by eye (#84). Noel's decisions (2026-12-06): every vehicle type; parking
// and summons can be on together, stacked, and both must stay readable; no correlation numbers.
//
// Data: site/static/data/summons/YYYY-MM.parquet (pipeline/build_summons.py), one row per point,
// month, vehicle category, law and code, with `n` summonses. Points are whole numbers like the
// parking layer's (lat5, lon5), and each row carries the crash map's own boundary ids.
//
// Drawn by the same overlay as illegal parking (overlay.svelte.js, thresholds in parking.js):
// a grid zoomed out, piles of chips zoomed in, 3D columns when tilted. Two things set the
// summonses apart from the parking reports, so the two read apart when both are on:
// - shape: a summons chip is a small square (a ticket), a parking report a round chip; tilted, a
//   summons column is square, a parking column round;
// - color: CHEKPEDS's marine (#105b63, the site's own dark teal) against the parking blue;
// and when both are on, the two piles at one spot stand side by side (parking on the left,
// summonses on the right) instead of one hiding the other. Contrast is tested in
// tests/summons.test.mjs.
import { dateWhere, areaWhere } from './sql.js';
import { POINT_KEY, monthSpan } from './parking.js';

export const TABLE = 'summons';
export const FOLDER = 'summons';

/** CHEKPEDS's marine: at least 3:1 on every basemap fill (WCAG 2.2 SC 1.4.11), darker than the
 * parking blue, and never one of the crash colors (red, orange, yellow). */
export const SUMMONS_COLOR = '#105b63';
/** 3D columns: the map's light brightens tops, so the discs start darker (tests check 3:1). */
export const DISC_COLOR = '#0b444a';
/** Grid circles: see-through fill, dark edge carries the contrast. */
export const CIRCLE_EDGE = '#062c30';
export const EDGE = '#ffffff';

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
/** "1110A · NYS Vehicle and Traffic Law"; no description: NYPD publishes none for the codes. */
export function codeLabel(law, code) {
	const g = lawGroup(law);
	return `${code || '(no code)'} · ${LAW[g] ?? (g || 'law not given')}`;
}
const LAW_SQL = `CASE WHEN chg_law_cd IN (${NYC_RULES.map((l) => `'${l}'`).join(', ')}) THEN 'NYC' ELSE coalesce(chg_law_cd, '') END`;

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** The map's dates and area, and the categories still on (`off` is switched off). */
export function summonsWhere(p, off = []) {
	const area = p.geo === 'custom'
		? (p.lngLats?.length ? `AND ${POINT_KEY} IN (SELECT k FROM ${TABLE}_custom)` : '')
		: areaWhere(p.geo, p.identifier);
	const cats = off.length ? `AND veh_category NOT IN (${off.map(q).join(', ')})` : '';
	return `${dateWhere(p.startDate, p.endDate)} ${area} ${cats}`;
}

/** Categories to switch off so only `on` stay on. */
export const onlyThese = (all, on) => all.filter((c) => !on.includes(c));

/**
 * One row per point in a box: the total, months, and two lists for the card, "CATEGORY: n" and
 * "LAW|CODE: n" (top codes first, NYC and NYCTRR as one law).
 */
export function pointsSQL(where, box) {
	const [[w, s], [e, n]] = box;
	const bb = `AND lon5 BETWEEN ${Math.floor(w * 1e5)} AND ${Math.ceil(e * 1e5)} AND lat5 BETWEEN ${Math.floor(s * 1e5)} AND ${Math.ceil(n * 1e5)}`;
	return `WITH b AS (SELECT * FROM ${TABLE} WHERE ${where} ${bb}),
    c AS (SELECT lat5, lon5, veh_category, sum(n) AS k FROM b GROUP BY ALL),
    d AS (SELECT lat5, lon5, ${LAW_SQL} || '|' || coalesce(violation_code, '') AS code, sum(n) AS k FROM b GROUP BY ALL),
    t AS (SELECT lat5, lon5, sum(n) AS n, MIN(year * 100 + month) AS first, MAX(year * 100 + month) AS last FROM b GROUP BY ALL)
    SELECT t.lat5 / 1e5 AS lat, t.lon5 / 1e5 AS lon, CAST(t.n AS DOUBLE) AS n, t.first, t.last,
      (SELECT STRING_AGG(veh_category || ': ' || k, '; ' ORDER BY k DESC, veh_category) FROM c
        WHERE c.lat5 = t.lat5 AND c.lon5 = t.lon5) AS cats,
      (SELECT STRING_AGG(code || ': ' || k, '; ' ORDER BY k DESC, code) FROM d
        WHERE d.lat5 = t.lat5 AND d.lon5 = t.lon5) AS codes
    FROM t`;
}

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
		<p class="pk-note">${esc(POINT_NOTE)} ${esc(RECORD_NOTE)} Source: NYPD via NYC Open Data, modified by BetaNYC.</p></div>`;
}

const ymInt = (s) => +s.replace('-', '');
/** The plain-language line under the switch, with the dates the data covers. */
export function statusLine({ mode, total, shown, firstMonth, lastMonth, startDate, endDate, capNote }) {
	const span = monthSpan(ymInt(firstMonth), ymInt(lastMonth));
	if (endDate < firstMonth || startDate > lastMonth) return `Summons data covers ${span}. Pick dates in that range to see summonses.`;
	const n = total.toLocaleString('en-US');
	const part = startDate < firstMonth || endDate > lastMonth ? ` (summons data covers ${span})` : '';
	if (!total) return `No summonses for these dates, area and vehicle types${part}.`;
	if (mode === 'grid') return `${n} summonses${part}. Circles add up the summonses nearby; zoom in to see each pile.`;
	if (mode === 'dense') return `${n} summonses${part}. Too many to pile up here (${shown.toLocaleString('en-US')} points in view), so circles add them up. Zoom in more, or pick fewer months.`;
	return `${n} summonses${part}. Each square is one summons; a pile stops at ${capNote}, with the total above.`;
}
