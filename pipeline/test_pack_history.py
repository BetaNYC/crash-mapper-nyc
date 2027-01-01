# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""pack_history.py: says what the City changed, and keeps nothing when crashes are missing.  uv run pipeline/test_pack_history.py"""
import csv
import json
import pathlib
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pack_history as p  # noqa: E402

COLS = ["collision_id", "crash_date", "number_of_persons_injured", "number_of_persons_killed", "borough"]


def run(rows, *args, cols=COLS):
    (p.DIR / "socrata").mkdir(parents=True, exist_ok=True)
    with (p.DIR / "socrata/part-000.csv").open("w", newline="") as f:
        csv.writer(f).writerows([cols, *(r[:len(cols)] for r in rows)])
    sys.argv = ["pack_history.py", *args]
    try:
        p.main()
    except SystemExit as e:
        return str(e)


with tempfile.TemporaryDirectory() as t:
    p.DIR = pathlib.Path(t)
    out, last = p.DIR / "crashes-history.parquet", p.DIR / "last.parquet"
    rows = [[str(i), f"20{12 + i % 2}-08-0{1 + i % 9}T00:00:00.000", "1", "0", "BRONX"] for i in range(1000)]
    assert run(rows + rows[:3]) is None  # three came twice
    assert json.loads((p.DIR / "history.json").read_text())["rows"] == 1000
    out.rename(last)

    new = [[*r] for r in rows[1:]] + [["new", "2012-08-01T00:00:00.000", "0", "1", ""]]
    new[0][2], new[1][4] = "3", ""
    con = p.duckdb.connect()
    assert run(new, "--last", str(last)) is None and out.exists()
    con.execute(f"CREATE TABLE h AS SELECT * FROM read_parquet('{out}')")
    said, lost = p.compare(con, last)
    assert "added 1 older crashes, took out 1, and edited 2." in said and "| People injured | 1,000 | 1,001 | +1 |" in said and "| People killed | 0 | 1 | +1 |" in said and not lost, said

    for bad, why in ((rows[20:], "only 980 crashes"), ([r for r in rows if r[1][:4] == "2012"] + [[f"x{r[0]}", "2012-08-01T00:00:00.000", *r[2:]] for r in rows], "in 2013-08")):
        out.unlink(missing_ok=True)
        assert why in run(bad, "--last", str(last)) and not out.exists(), why
    assert run(rows[20:], "--last", str(last), "--fewer-ok") is None and out.exists()
    out.unlink()
    assert "no column borough" in run(rows, "--last", str(last), "--fewer-ok", cols=COLS[:4]) and not out.exists()
print("ok")
