// The link (src/lib/state/link.js): every old link still says what it said, and what is written reads back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryToChart, chartDefaults, chartLink, mapDefaults, mapLink, menuLinks, readLink } from '../src/lib/state/link.js';
import { defaults } from '../src/lib/panels.js';

const read = (link, compact = false) => { const u = new URL(link, 'https://betanyc.github.io/crash-mapper-nyc/'); return readLink({ hash: u.hash, search: u.search }, '2026-12', compact); };
const TYPES = 'cinj=true&minj=false&pinj=true&cfat=true&mfat=true&pfat=false';

test('an empty link opens the defaults', () => {
	const l = read('');
	assert.equal(l.view, 'map');
	assert.deepEqual(l.f, mapDefaults());
	assert.deepEqual(l.c, chartDefaults('2026-12'));
	assert.deepEqual([l.geo, l.id, l.start, l.end, l.center, l.zoom, l.pitch, l.bearing, l.parking, l.summons, l.disks, l.top], ['citywide', '', '', '', null, null, 0, 0, false, false, false, false]);
});

test('crashmapper.org map links', () => {
	const l = read(`#/?lat=40.7&lng=-73.95&zoom=12&startDate=2017-03&endDate=2017-05&geo=community_board&identifier=306&noInjFat=false&${TYPES}&vcar=false`);
	assert.deepEqual([l.center, l.zoom, l.start, l.end, l.geo, l.id], [[-73.95, 40.7], 12, '2017-03', '2017-05', 'community_board', '306']);
	assert.deepEqual(l.f.filterType, { injury: { cyclist: true, motorist: false, pedestrian: true }, fatality: { cyclist: true, motorist: true, pedestrian: false }, noInjuryFatality: false });
	assert.deepEqual([l.f.filterVehicle.car, l.f.filterVehicle.truck], [false, true]);
	assert.equal(read('#/?startDate=soon&zoom=x').start, '');
});

test('vis.crashmapper.org chart links, as a query string', () => {
	const l = read(`?view=compare&geo=nypd_precinct&primary=Brooklyn,%20NYPD%20Precinct%2078&p1start=2015-01&p1end=2017-12&trendAggMonths=3&reference=brooklyn&${TYPES}`);
	assert.deepEqual([l.view, l.c.view, l.c.geo, l.c.primary, l.c.p1start, l.c.p1end, l.c.trendAggMonths, l.c.reference], ['compare', 'compare', 'nypd_precinct', 'Brooklyn, NYPD Precinct 78', '2015-01', '2017-12', 3, 'brooklyn']);
	assert.equal(l.c.filterType.injury.unknown, false, 'Unknown counts only when a harm\'s three types are on');
	assert.equal(read('?view=trend&reference=custom').c.reference, 'citywide'); // #125
	assert.equal(read('?view=nonsense').view, 'map');
});

test('a tag in the query string never replaces the hash (#52)', () => {
	const l = read('?utm_source=news#/?view=rank&geo=senate');
	assert.deepEqual([l.view, l.c.geo], ['rank', 'senate']);
	assert.equal(read('?utm_source=news#/?geo=senate&identifier=27').id, '27');
});

test('areas by old names: "Manhattan, 101" is 101; an intersection\'s name stays whole', () => {
	assert.equal(read('#/?geo=community_board&identifier=Manhattan,%20101').id, '101');
	assert.equal(read('#/?geo=borough&identifier=Staten%20Island').id, 'Staten Island');
	assert.equal(read('#/?geo=intersection&identifier=BRONX,%20A%20%26%20B%7C12').id, 'BRONX, A & B|12');
});

test('drawn areas: one without a name, two with; layers, tilt (60 at most), and keys we ignore', () => {
	const ring = [[-73.99, 40.74], [-73.97, 40.74], [-73.97, 40.76]], r = JSON.stringify(ring);
	assert.deepEqual(read(`#/?geo=custom&lngLats=${r}`).drawn, [{ name: '', ring }]);
	assert.deepEqual(read(`#/?geo=custom&lngLats=${encodeURIComponent(r)}&lngLats2=${r}&area2=Home`).drawn.map((d) => d.name), ['', 'Home']);
	assert.deepEqual(read(`?view=trend&lngLats=${r}`).drawn.length, 1);
	const l = read('#/?parking=true&summons=true&inj=1&top=1&pitch=80&bearing=-20&injc=1&sh=1');
	assert.deepEqual([l.parking, l.summons, l.disks, l.top, l.pitch, l.bearing], [true, true, true, true, 60, -20]);
});

test('the map\'s link reads back the same, and only says what differs', () => {
	const f = { ...mapDefaults(), startDate: '2026-10', endDate: '2026-11', geo: 'senate', identifier: '27' };
	const m = { f, drawn: [], panels: defaults(), compact: false, center: { lat: 40.71, lng: -73.96 }, zoom: 11.4, pitch: 0, bearing: 0, parking: false, summons: false, disks: false, top: false };
	const plain = mapLink(m);
	assert.equal(plain, '#/?lat=40.71000&lng=-73.96000&zoom=11.4&startDate=2026-10&endDate=2026-11&geo=senate&identifier=27&noInjFat=false&cinj=true&minj=true&pinj=true&cfat=true&mfat=true&pfat=true&vcar=true&vtruck=true&vmotorcycle=true&vbicycle=true&vsuv=true&vbusvan=true&vscooter=true&vother=true');
	const l = read(plain);
	assert.deepEqual([l.start, l.end, l.geo, l.id, l.f.filterType], ['2026-10', '2026-11', 'senate', '27', f.filterType]);
	const all = read(mapLink({ ...m, pitch: 45.2, bearing: 20, parking: true, summons: true, disks: true, top: true, panels: { ...defaults(), full: true, stats: false } }));
	assert.deepEqual([all.pitch, all.bearing, all.parking, all.summons, all.disks, all.top, all.panels.full, all.panels.stats], [45, 20, true, true, true, true, true, false]);
	assert.doesNotMatch(mapLink({ ...m, drawn: [{ name: 'A', ring: [[0, 0], [1, 0], [1, 1]] }] }), /lngLats/, 'a drawn area is in the link only while it is the area');
});

test('the address picked goes in the link and comes back; an old link, a chart page and a query string have none (#159)', () => {
	const m = { f: mapDefaults(), drawn: [], panels: defaults(), compact: false, center: { lat: 40.71, lng: -73.96 }, zoom: 11, pitch: 0, bearing: 0, parking: false, summons: false, disks: false, top: false };
	assert.equal(read(mapLink({ ...m, address: '37-12 35 AVENUE, Queens' })).address, '37-12 35 AVENUE, Queens');
	for (const address of ['', undefined]) assert.equal(mapLink({ ...m, address }), mapLink(m));
	assert.doesNotMatch(mapLink(m), /address/);
	for (const old of ['', '#/?lat=40.7&lng=-73.95&zoom=12', '?view=trend&geo=borough', '?address=250 BROADWAY, Manhattan']) assert.equal(read(old).address, '', old);
});

test('the zoom goes out and comes back: two decimals at most, a whole number stays whole', () => {
	const f = { ...mapDefaults(), startDate: '2026-10', endDate: '2026-11' };
	const out = (zoom) => mapLink({ f, drawn: [], panels: defaults(), compact: false, center: { lat: 40.71, lng: -73.96 }, zoom, pitch: 0, bearing: 0, parking: false, summons: false, disks: false, top: false });
	for (const [zoom, words] of [[10.5, '10.5'], [9.81, '9.81'], [11, '11'], [11.000001, '11'], [9.8149, '9.81']]) {
		assert.equal(new URLSearchParams(out(zoom).slice(3)).get('zoom'), words);
		assert.equal(read(out(zoom)).zoom, +words);
	}
	assert.equal(read('#/?lat=40.7&lng=-73.95&zoom=11').zoom, 11, 'an old link');
});

test('Compare (#156): two areas at first; a link from before the choice still shows two time periods', () => {
	assert.equal(read('').c.compare, 'areas');
	for (const old of ['?view=compare&geo=borough&primary=Queens&p1start=2015-01', '#/?view=compare', '#/?view=compare&compare=nonsense']) assert.equal(read(old).c.compare, 'periods', old);
	assert.equal(read('#/?view=trend').c.compare, 'areas', 'a link to another page: Compare opens on two areas');
	for (const compare of ['areas', 'periods']) for (const view of ['compare', 'trend']) assert.equal(read(chartLink({ ...chartDefaults('2026-12'), view, compare }, [])).c.compare, compare);
});

test('a chart page\'s link reads back the same', () => {
	const c = { ...chartDefaults('2026-12'), view: 'vehicle', geo: 'borough', primary: 'Queens', secondary: 'Bronx', reference: 'queens', trendAggMonths: 6 };
	c.filterType.fatality.unknown = true;
	c.filterVehicle.suv = false;
	const drawn = [{ name: 'Home', ring: [[-73.9, 40.7], [-73.8, 40.7], [-73.8, 40.8]] }], l = read(chartLink(c, drawn));
	assert.deepEqual(l.c, c);
	assert.deepEqual(l.drawn, drawn);
});

test('map to chart page: the area, the dates and the filters go along; Period B is whole years earlier (#74, 97)', () => {
	const f = { ...mapDefaults(), startDate: '2025-02', endDate: '2026-05', geo: 'community_board', identifier: '306' }, c = chartDefaults('2026-12');
	c.primary = 'City Council 3';
	f.filterVehicle.car = false;
	f.filterType.fatality.cyclist = false;
	carryToChart(f, c);
	assert.deepEqual([c.geo, c.primary, c.pendingId, c.p1start, c.p1end, c.p2start, c.p2end], ['community_board', '', '306', '2025-02', '2026-05', '2023-02', '2024-05']);
	assert.deepEqual([c.filterType.injury.unknown, c.filterType.fatality.unknown, c.filterVehicle.car], [true, false, false]);
	carryToChart({ ...f, geo: 'citywide', identifier: '' }, c);
	assert.equal(c.geo, 'community_board', 'the whole city is not a chart page boundary');
});

test("About's menu goes where the menu on the page the person came from would (#155)", () => {
	const map = '#/?lat=40.72&lng=-73.99&zoom=13&startDate=2026-08&endDate=2026-09&geo=community_board&identifier=103&cinj=true&minj=true&pinj=false&cfat=true&mfat=true&pfat=true&vtruck=false&parking=true';
	const area = { name: 'Here', ring: [[-73.99, 40.74], [-73.97, 40.74], [-73.97, 40.76]] };
	const m = read(map), chart = read('#/?view=trend&geo=community_board&reference=queens&trendAggMonths=3&primary=Manhattan, Community Board 102&secondary=Manhattan, Community Board 104').c;
	const was = structuredClone(chart);

	// from the map: its area, dates and filters go along, and what was picked on the chart pages before stays
	const l = menuLinks('map', map, { ...m.f, geo: m.geo, identifier: m.id, startDate: m.start, endDate: m.end }, chart, [area]);
	assert.deepEqual(chart, was); // nothing changes on the page itself
	assert.equal(l.map, map);
	const { c, drawn } = read(l.compare);
	assert.deepEqual([c.view, c.geo, c.primary, c.secondary, c.reference, c.trendAggMonths, drawn[0].name], ['compare', 'community_board', '103', 'Manhattan, Community Board 104', 'queens', 3, 'Here']);
	assert.deepEqual([c.p1start, c.p1end, c.p2start, c.p2end], ['2026-08', '2026-09', '2025-08', '2025-09']);
	assert.deepEqual([c.filterType.injury.pedestrian, c.filterType.fatality.pedestrian, c.filterVehicle.truck], [false, true, false]);

	// from a chart page: the same choices on every other one
	const k = menuLinks('trend', map, null, chart, []);
	assert.deepEqual(['trend', 'vehicle', 'compare', 'rank'].map((v) => ({ ...read(k[v]).c, view: 'trend' })), [was, was, was, was]);
	assert.equal(k.map, map);
});

test('a chart link gives the map no filters: the map opened from it shows everyone (#149)', () => {
	const c = chartDefaults('2026-12');
	c.filterType.fatality.cyclist = false;
	c.filterVehicle.car = false;
	const l = read(chartLink(c, []));
	assert.deepEqual([l.f.filterType, l.f.filterVehicle], [mapDefaults().filterType, mapDefaults().filterVehicle]);
	assert.deepEqual([l.c.filterType.fatality.cyclist, l.c.filterVehicle.car], [false, false], 'the chart keeps its own');
	assert.equal(read('#/?cfat=false').f.filterType.fatality.cyclist, false, 'a map link keeps its own');
});

test('the chart pages open with deaths on; a link that turns them off keeps them off', () => {
	const deaths = (link) => Object.values(read(link).c.filterType.fatality);
	for (const link of ['', '#/?view=rank&geo=borough', '?view=trend&geo=borough&primary=Queens']) assert.deepEqual(deaths(link), [true, true, true, true], link);
	assert.deepEqual(deaths('#/?view=rank&cinj=true&minj=true&pinj=true&cfat=false&mfat=false&pfat=false'), [false, false, false, false]);
});
