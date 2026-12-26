// What a click on a desktop says for a crash and a parking spot. Phones show the same in cards.
import { monthSpan } from '../parking.js';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The original infowindow (nyc-crash-mapper src/index.html), one block per crash group at the spot. */
export function crashHTML(groups) {
	const rows = (p) => [['Total Crashes', p.total_crashes], ['On Street Name', p.on_street_name], ['Cross Street Name', p.cross_street_name],
		['Cyclists Injured', p.cyclist_injured], ['Cyclists Killed', p.cyclist_killed], ['Motorists Injured', p.motorist_injured],
		['Motorists Killed', p.motorist_killed], ['Pedestrians Injured', p.pedestrian_injured], ['Pedestrians Killed', p.pedestrian_killed],
		...(p.other_injured || p.other_killed ? [['Unknown Injured', p.other_injured], ['Unknown Killed', p.other_killed]] : [])]
		.map(([k, v]) => `<h4>${k}</h4><p>${esc(v)}</p>`).join('');
	return `<div class="pop">${groups.map((g) => `<div class="grp">${rows(g)}</div>`).join('')}</div>`;
}

/** A parking spot: the plain facts, and that a report is not a proven violation. */
export function pkHTML(r) {
	const types = String(r.types ?? '').split('; ').map((t) => `<li>${esc(t)}</li>`).join('');
	return `<div class="pop pk"><h4>Illegal parking reports to 311</h4>
			<p>${esc(r.n.toLocaleString('en-US'))} report${r.n === 1 ? '' : 's'} at this spot, ${esc(monthSpan(r.first, r.last))}</p>
			${r.addr ? `<h4>Address given</h4><p>${esc(r.addr)}</p>` : ''}
			<h4>By type</h4><ul>${types}</ul>
			<p class="pk-note">A report to 311 is not a proven violation. Source: NYC 311 via NYC Open Data, modified by BetaNYC.</p></div>`;
}
