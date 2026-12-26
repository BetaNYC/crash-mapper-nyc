"""Is a built data folder whole? Every file its list names is there and has its size (build_packs.py writes the
list), and every month since the first has its crash files. Prints how many crashes it has; stops (exit 1) if
anything is missing. scripts/data_store.sh asks before data is kept and after it is read back. Standard library only.

Usage: python3 pipeline/check_data.py FOLDER
"""
import json
import pathlib
import sys


def problems(data: pathlib.Path) -> list[str]:
    try:
        meta = json.loads((data / "meta.json").read_text())
        packs = f"packs/{meta['build']}"
        files = json.loads((data / packs / "files.json").read_text())
        size = json.loads((data / packs / "index.json").read_text())["size"]
        month, last, rows = meta["min_month"], meta["max_month"], int(meta["rows"])
    except (OSError, ValueError, KeyError, TypeError) as e:
        return [f"no list of files to go by: {type(e).__name__} {e}"]
    need = {"boundaries/borough.geojson", f"{packs}/index.json", f"{packs}/totals/citywide.json"}
    need |= {f"{packs}/{s}/{cut}/{key}.bin" for s, cuts in size.items() for cut, keys in cuts.items() for key in keys}
    while month <= last:
        need |= {f"{packs}/{s}/m/{month}.bin" for s in ("hurt", "none")}
        y, m = map(int, month.split("-"))
        month = f"{y + m // 12}-{m % 12 + 1:02d}"
    out = [f"{f} is not in the list" for f in sorted(need - set(files))]
    for f, n in files.items():
        have = (data / f).stat().st_size if (data / f).is_file() else None
        if not n or have != n:
            out.append(f"{f} is {'missing' if have is None else f'{have:,} bytes'}, not {n:,} bytes")
    return out if rows > 0 else [*out, "no crashes"]


if __name__ == "__main__":
    folder = pathlib.Path(sys.argv[1])
    bad = problems(folder)
    for b in bad[:8]:
        print(b, file=sys.stderr)
    if bad:
        sys.exit(f"{folder}: {len(bad)} problem(s); this data is not whole")
    print(json.loads((folder / "meta.json").read_text())["rows"])
