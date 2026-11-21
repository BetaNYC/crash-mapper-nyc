// The 500 intersections' metadata (#65), set once by the page from meta.json and read by the
// map's filter panel, the chart pages and the About and Help pages. `b` is where the district
// lines come from (meta.json `boundaries`, #82).
export const ix = $state({ m: null, b: null });
