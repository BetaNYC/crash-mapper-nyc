// The link: everything a shared link keeps, read and written here and nowhere else. Pure functions.
// Keys are crashmapper.org's (map) and vis.crashmapper.org's (chart pages), in the hash:
//   #/?lat=&lng=&zoom=&startDate=YYYY-MM&endDate=&geo=&identifier=&cinj=true&...
//   #/?view=trend&geo=&primary=&p1start=&...      also as a plain query string, ?view=trend&...
// so a link copied from the old sites opens the same view here. Our own keys came later:
//   parking, summons (#36, #84), inj=1 (disks), top=1 (#119), pitch, bearing, full, hide (panels.js),
//   area1, lngLats2, area2 (drawn.js), uinj, ufat (#74), compare=areas|periods (#156),
//   address (#159: the address picked in the search, looked up again when the link opens). Ignored on purpose: injc, sh, utm_...
import { addMonths, monthsBetween, GEO_LABELS } from '../chart/data.js';
import { readDrawn, writeDrawn } from '../drawn.js';
import { readPanels, writePanels } from '../panels.js';

export const CHART_VIEWS = ['trend', 'vehicle', 'compare', 'rank'];
const TYPE_KEYS = [['cinj', 'injury', 'cyclist'], ['minj', 'injury', 'motorist'], ['pinj', 'injury', 'pedestrian'],
	['cfat', 'fatality', 'cyclist'], ['mfat', 'fatality', 'motorist'], ['pfat', 'fatality', 'pedestrian']];
const VEH_KEYS = ['car', 'truck', 'motorcycle', 'bicycle', 'suv', 'busvan', 'scooter', 'other'];
/** vis.crashmapper.org had no key for people of no stated type. */
const UNKNOWN_KEYS = [['uinj', 'injury'], ['ufat', 'fatality']];
const CHART_GEOS = GEO_LABELS.map(([k]) => k);
// An old link's reference=custom opens on Citywide: a drawn area has its own line on Trend now (#125).
const REFS = ['citywide', 'manhattan', 'bronx', 'queens', 'brooklyn', 'staten island'];

const everyVehicle = () => Object.fromEntries(VEH_KEYS.map((k) => [k, true]));
/** The map counts Unknown people for a harm when all three types of it are on (data/crashes.js typeTest). */
const unknownLikeMap = (ft, g) => ft[g].cyclist && ft[g].motorist && ft[g].pedestrian;

/** The map's filters at first: every injury and death, every vehicle, as crashmapper.org (makeDefaultState). */
export const mapDefaults = () => ({ startDate: '', endDate: '', geo: 'citywide', identifier: '',
	filterType: { injury: { cyclist: true, motorist: true, pedestrian: true }, fatality: { cyclist: true, motorist: true, pedestrian: true }, noInjuryFatality: false },
	filterVehicle: everyVehicle() });

/** The chart pages' settings at first (reduxHydrateState.js): City Council, against the whole city, injuries and
 * deaths on (deaths were off there, so Rank read "0 fatalities"; Noel, 2026-12-30), Period A the past year, Period B the year before. @param {string} month this month, 'YYYY-MM' */
export const chartDefaults = (month) => ({ view: 'trend', geo: 'city_council', primary: '', secondary: '', pendingId: '', reference: 'citywide',
	p1start: addMonths(month, -12), p1end: month, p2start: addMonths(month, -24), p2end: addMonths(month, -12), trendAggMonths: 1, compare: 'areas',
	filterType: { injury: { cyclist: true, motorist: true, pedestrian: true, unknown: true }, fatality: { cyclist: true, motorist: true, pedestrian: true, unknown: true }, noInjuryFatality: false },
	filterVehicle: everyVehicle() });

const bool = (q, k) => (q.get(k) === 'true' ? true : q.get(k) === 'false' ? false : undefined);
const month = (q, k) => (/^\d{4}-\d{2}$/.test(q.get(k) ?? '') ? q.get(k) : '');
const readVehicles = (q, v) => { for (const k of VEH_KEYS) if (bool(q, `v${k}`) !== undefined) v[k] = bool(q, `v${k}`); };

/** vis.crashmapper.org's keys, over the settings `c`. */
function readChart(q, c) {
	if (CHART_VIEWS.includes(q.get('view') ?? '')) c.view = q.get('view');
	if (CHART_GEOS.includes(q.get('geo') ?? '')) c.geo = q.get('geo');
	if (REFS.includes(q.get('reference') ?? '')) c.reference = q.get('reference');
	for (const k of ['primary', 'secondary']) if (q.get(k)) c[k] = q.get(k);
	for (const k of ['p1start', 'p1end', 'p2start', 'p2end']) if (month(q, k)) c[k] = month(q, k);
	// #156: a link to Compare from before the choice was made for two time periods, and still shows them
	c.compare = ['areas', 'periods'].includes(q.get('compare') ?? '') ? q.get('compare') : c.view === 'compare' ? 'periods' : 'areas';
	if (+q.get('trendAggMonths')) c.trendAggMonths = +q.get('trendAggMonths');
	if (TYPE_KEYS.every(([k]) => bool(q, k) !== undefined)) for (const [k, g, t] of TYPE_KEYS) c.filterType[g][t] = bool(q, k);
	// A link without uinj/ufat (an older one, or vis.crashmapper.org's) counts Unknown as the map would.
	for (const [k, g] of UNKNOWN_KEYS) c.filterType[g].unknown = bool(q, k) ?? unknownLikeMap(c.filterType, g);
	readVehicles(q, c.filterVehicle);
}

/**
 * Everything a link says, over the defaults.
 * @param {{ hash: string, search: string }} link location @param {string} thisMonth 'YYYY-MM' @param {boolean} compact a phone or a short screen
 */
export function readLink({ hash, search }, thisMonth, compact = false) {
	const q = new URLSearchParams(hash.replace(/^#\/?\??/, '')), old = new URLSearchParams(search);
	const f = mapDefaults(), c = chartDefaults(thisMonth);
	let view = 'map', drawn = [];
	const asked = q.get('view') ?? old.get('view');
	// A chart link's filters are the charts' own (an old one often has deaths off): the map opened from it starts with everyone (#149).
	if (!CHART_VIEWS.includes(q.get('view') ?? '')) {
		for (const [k, g, t] of TYPE_KEYS) if (bool(q, k) !== undefined) f.filterType[g][t] = bool(q, k);
		if (bool(q, 'noInjFat') !== undefined) f.filterType.noInjuryFatality = bool(q, 'noInjFat');
		readVehicles(q, f.filterVehicle);
	}
	if (asked && CHART_VIEWS.includes(asked)) {
		// Read the one the view came from, so a tag such as ?utm_source=... cannot replace the hash (#52).
		const from = q.get('view') ? q : old;
		readChart(from, c);
		drawn = readDrawn(from); // #86
		view = asked;
	}
	if (!drawn.length) drawn = readDrawn(q);
	let id = q.get('identifier') ?? '';
	if (q.get('geo') !== 'intersection') { // intersection keys are "BOROUGH, NAME|id"; keep them whole
		if (id.includes(',')) id = id.split(',')[1].trim(); // chart page links: "Manhattan, 101"
		id = id.match(/(\d+)$/)?.[1] ?? id;
	}
	const lat = +q.get('lat'), lng = +q.get('lng');
	return { view, f, c, drawn, panels: readPanels(q, compact), start: month(q, 'startDate'), end: month(q, 'endDate'), geo: q.get('geo') ?? 'citywide', id,
		center: lat && lng ? [lng, lat] : null, zoom: +q.get('zoom') || null,
		// a tilted or turned map keeps its tilt and turn (#36: 3D chips)
		pitch: Math.min(Math.max(+q.get('pitch') || 0, 0), 60), bearing: +q.get('bearing') || 0,
		parking: bool(q, 'parking') === true, summons: bool(q, 'summons') === true, disks: q.get('inj') === '1', top: q.get('top') === '1', address: q.get('address') ?? '' };
}

/**
 * The map's link.
 * @param {{ f: any, drawn: any[], panels: any, compact: boolean, center: { lat: number, lng: number }, zoom: number, pitch: number, bearing: number,
 *   parking: boolean, summons: boolean, disks: boolean, top: boolean, address?: string }} m
 */
export function mapLink({ f, drawn, panels, compact, center, zoom, pitch, bearing, parking, summons, disks, top, address }) {
	const q = new URLSearchParams({ lat: center.lat.toFixed(5), lng: center.lng.toFixed(5), zoom: String(+zoom.toFixed(2)),
		startDate: f.startDate, endDate: f.endDate, geo: f.geo, identifier: f.identifier ?? '', noInjFat: String(f.filterType.noInjuryFatality) });
	if (f.geo === 'custom') writeDrawn(q, drawn);
	for (const [k, g, t] of TYPE_KEYS) q.set(k, String(f.filterType[g][t]));
	for (const v of VEH_KEYS) q.set(`v${v}`, String(f.filterVehicle[v]));
	if (parking) q.set('parking', 'true');
	if (summons) q.set('summons', 'true');
	if (disks) q.set('inj', '1');
	if (top) q.set('top', '1');
	if (address) q.set('address', address);
	// tilt and turn only when used, so a flat map's link stays as it was
	if (Math.round(pitch)) q.set('pitch', String(Math.round(pitch)));
	if (Math.round(bearing)) q.set('bearing', String(Math.round(bearing)));
	writePanels(q, panels, compact);
	return `#/?${q}`;
}

/** A chart page's link. */
export function chartLink(c, drawn) {
	const q = new URLSearchParams({ view: c.view, geo: c.geo, reference: c.reference, p1start: c.p1start, p1end: c.p1end,
		p2start: c.p2start, p2end: c.p2end, trendAggMonths: String(c.trendAggMonths), compare: c.compare });
	if (c.primary) q.set('primary', c.primary);
	if (c.secondary) q.set('secondary', c.secondary);
	writeDrawn(q, drawn);
	for (const [k, g, t] of TYPE_KEYS) q.set(k, String(c.filterType[g][t]));
	for (const [k, g] of UNKNOWN_KEYS) q.set(k, String(c.filterType[g].unknown));
	for (const v of VEH_KEYS) q.set(`v${v}`, String(c.filterVehicle[v]));
	return `#/?${q}`;
}

/**
 * Map to chart page: the map's area, dates and filters go along (issue 97; Noel, 2026-11-20, #74: the original
 * went back to its own defaults, so Compare could read "0 killed"). Period A is the map's dates; Period B is the
 * same months a whole number of years earlier, so both start in the same month, last as long and never overlap.
 * Changes `c`.
 */
export function carryToChart(f, c) {
	if (CHART_GEOS.includes(f.geo) && f.geo !== c.geo) { c.geo = f.geo; c.primary = ''; c.secondary = ''; }
	if (f.identifier) c.pendingId = String(f.identifier);
	if (f.startDate && f.endDate) {
		const years = Math.ceil(monthsBetween(f.startDate, f.endDate).length / 12);
		c.p1start = f.startDate; c.p1end = f.endDate;
		c.p2start = addMonths(f.startDate, -12 * years); c.p2end = addMonths(f.endDate, -12 * years);
	}
	for (const g of ['injury', 'fatality']) {
		for (const t of ['cyclist', 'motorist', 'pedestrian']) c.filterType[g][t] = f.filterType[g][t];
		c.filterType[g].unknown = unknownLikeMap(f.filterType, g);
	}
	c.filterType.noInjuryFatality = f.filterType.noInjuryFatality;
	c.filterVehicle = { ...f.filterVehicle };
}

/**
 * Each page's link, for the menu on About (#155): where the menu on this page would go now.
 * @param {string} view the page that is open @param {string} map the map's link @param {any} f the map's filters, to take along; none: the chart pages keep theirs
 */
export function menuLinks(view, map, f, c, drawn) {
	c = structuredClone(c);
	if (f) carryToChart(f, c);
	if (c.pendingId) c.primary = c.pendingId; // the chart page gives a bare number its name (names.js canonicalKey)
	return { map, ...Object.fromEntries(CHART_VIEWS.map((v) => [v, chartLink({ ...c, view: v }, drawn)])) };
}
