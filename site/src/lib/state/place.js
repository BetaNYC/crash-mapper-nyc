// The way back from About, which is a page of its own (#154): the page's link when it was left, and the map's, since a
// chart page's link does not hold the map's choices. For this tab, until it closes.
import { asset } from '$app/paths';

/** The About page's address. asset() and not resolve(): the map loads the first already, and resolve() would add to its first visit. */
export const ABOUT = asset('/about/');
const KEY = 'crashmap.place';

/** @param {{ here: string, map: string }} place the ends of two addresses, after the path */
export function keepPlace(place) { try { sessionStorage.setItem(KEY, JSON.stringify(place)); } catch { /* back opens the map as it starts */ } }
/** @returns {{ here: string, map: string } | null} */
export function keptPlace() { try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { return null; } }
