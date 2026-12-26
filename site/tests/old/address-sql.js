// The address search's old SQL, kept as the answer key like sql.js.
/** Smallest string greater than every string starting with `s`. */
function after(s) {
	return s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + 1);
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** SQL for up to `limit` matches. A range on skey lets DuckDB skip row groups. */
export function searchSQL(p, limit = 6) {
	return `SELECT label, boro, zip, lon, lat, borough, community_board, city_council
    FROM addresses
    WHERE skey >= ${q(p.key)} AND skey < ${q(after(p.key))} AND num = ${q(p.num)}
    ${p.boro ? `AND boro = ${q(p.boro)}` : ''}
    ORDER BY skey = ${q(p.key)} DESC, length(skey), boro
    LIMIT ${limit}`;
}
