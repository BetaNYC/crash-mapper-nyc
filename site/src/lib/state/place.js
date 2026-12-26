// The way back from About, which is a page of its own (#154): the page's link when it was left, and every page's
// (link.js menuLinks): About's menu goes there, and one page's link does not hold another's choices. For this tab, until it closes.
import { asset } from '$app/paths';

/** The About page's address. asset() and not resolve(): the map loads the first already, and resolve() would add to its first visit. */
export const ABOUT = asset('/about/');
const KEY = 'crashmap.place';

/** @typedef {{ here: string, links?: Record<string, string> }} Place the ends of addresses, after the path */
/** @param {Place} place */
export function keepPlace(place) { try { sessionStorage.setItem(KEY, JSON.stringify(place)); } catch { /* back opens the map as it starts */ } }
/** @returns {Place | null} */
export function keptPlace() { try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { return null; } }
