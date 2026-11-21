"""Tests for the corner rule in pipeline/fetch_intersections.py (#79): exit-route names and
fake corners from LION pieces that carry two names. Needs DuckDB.
Run: uv run --with duckdb --with pyogrio --with pyarrow python -m unittest pipeline/test_fetch_intersections.py
(site/tests/pipeline.test.mjs runs it as part of `npm test`)."""
import sys
import unittest
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_intersections import CORNERS_SQL  # noqa: E402


def corners(rows):
    """rows: (sid, node_from, node_to, name). Returns {node_id: (name, n_streets)}."""
    con = duckdb.connect()
    con.execute("CREATE TABLE street (sid VARCHAR, node_from INTEGER, node_to INTEGER, name VARCHAR, lboro VARCHAR, rboro VARCHAR)")
    con.executemany("INSERT INTO street VALUES (?, ?, ?, ?, '2', '2')", rows)
    return {n: (name, k) for n, name, k, _ in con.execute(CORNERS_SQL).fetchall()}


class Corners(unittest.TestCase):
    def test_plain_crossing(self):
        got = corners([("1", 1, 10, "A STREET"), ("2", 10, 2, "A STREET"), ("3", 3, 10, "B AVENUE")])
        self.assertEqual(got, {10: ("A STREET & B AVENUE", 2)})

    def test_bend_is_not_a_corner(self):
        self.assertEqual(corners([("1", 1, 10, "A STREET"), ("2", 10, 2, "A STREET")]), {})

    def test_exit_name_dropped_from_a_street_piece(self):
        # E 138 St & Exterior St: one Exterior St piece is also filed as the Deegan exit route
        got = corners([("1", 1, 10, "EXTERIOR STREET"), ("1", 1, 10, "MAJOR DEEGAN EXPWY SB ET 3"),
                       ("2", 10, 2, "EXTERIOR STREET"), ("3", 3, 10, "EAST 138 STREET")])
        self.assertEqual(got, {10: ("EAST 138 STREET & EXTERIOR STREET", 2)})

    def test_exit_name_kept_when_it_is_the_only_name(self):
        got = corners([("1", 1, 10, "BQE EB ENTRANCE QUEENS BLVD WB"), ("2", 2, 10, "66 STREET")])
        self.assertEqual(got, {10: ("66 STREET & BQE EB ENTRANCE QUEENS BLVD WB", 2)})

    def test_other_second_names_stay(self):
        # a service road at street level is a street name, not an exit route
        got = corners([("1", 1, 10, "BORDEN AVENUE"), ("1", 1, 10, "QUEENS MIDTOWN EXPRESSWAY SR S"),
                       ("2", 2, 10, "MAURICE AVENUE")])
        self.assertEqual(got, {10: ("BORDEN AVENUE & MAURICE AVENUE & QUEENS MIDTOWN EXPRESSWAY SR S", 3)})

    def test_one_piece_with_two_names_is_not_a_corner(self):
        self.assertEqual(corners([("1", 1, 10, "155 AVENUE"), ("1", 1, 10, "COZINE AVENUE")]), {})

    def test_two_pieces_sharing_a_name_are_not_a_corner(self):
        got = corners([("1", 1, 10, "78 STREET"), ("1", 1, 10, "SAPPHIRE STREET"), ("2", 10, 2, "78 STREET")])
        self.assertEqual(got, {})

    def test_two_exit_names_alone_are_not_a_corner(self):
        got = corners([("1", 1, 10, "GRAND CENTRAL PARKWAY ET 7 WB"), ("1", 1, 10, "LA GUARDIA AIRPORT EXIT")])
        self.assertEqual(got, {})

    def test_alias_street_crossing_a_real_street(self):
        got = corners([("1", 1, 10, "78 STREET"), ("1", 1, 10, "SAPPHIRE STREET"), ("2", 10, 2, "78 STREET"),
                       ("3", 3, 10, "C AVENUE")])
        self.assertEqual(got, {10: ("78 STREET & C AVENUE & SAPPHIRE STREET", 3)})


if __name__ == "__main__":
    unittest.main()
