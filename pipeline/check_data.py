"""Is a built data folder whole? Every file its list names is there and has its size (build_packs.py writes the
list), every month since the first has its crash files, and no month between two others is empty. Prints how many
crashes it has; stops (exit 1) if anything is missing. scripts/data_store.sh asks before data is kept and after it
is read back. Standard library only.

With LAST, the data kept last: also stops when that has over 1% more crashes, or a month of crashes, parking
complaints or summonses that is gone or fell by over 20%. A newest month that has just begun may do anything.
--fewer-ok: a person says fewer is right (the City took some back). Never for a month that is gone.

Usage: python3 pipeline/check_data.py FOLDER [LAST] [--fewer-ok]
"""
import json
import pathlib
import sys


def between(first: str, last: str) -> list[str]:
    """The months from first to last, both too."""
    a, b = (int(m[:4]) * 12 + int(m[5:]) - 1 for m in (first, last))
    return [f"{i // 12}-{i % 12 + 1:02d}" for i in range(a, b + 1)]


def months(data: pathlib.Path) -> dict[str, dict[str, int]]:
    """How many crashes, complaints and summonses each month has, as the site will count them."""
    packs = data / "packs" / json.loads((data / "meta.json").read_text())["build"]
    total = json.loads((packs / "totals/citywide.json").read_text())
    out: dict[str, dict[str, int]] = {"crashes": {}}
    first = int(total["from"][:4]) * 12 + int(total["from"][5:]) - 1
    for m, n in zip(total["month"], total["crashes"]):
        name = f"{(first + m) // 12}-{(first + m) % 12 + 1:02d}"
        out["crashes"][name] = out["crashes"].get(name, 0) + n
    for src, word in (("parking", "complaints"), ("summons", "summonses")):
        if (packs / src / "meta.json").exists():
            out[word] = {m["month"]: m[word] for m in json.loads((packs / src / "meta.json").read_text())["months"]}
    return out


def problems(data: pathlib.Path) -> list[str]:
    try:
        meta = json.loads((data / "meta.json").read_text())
        packs = f"packs/{meta['build']}"
        files = json.loads((data / packs / "files.json").read_text())
        size = json.loads((data / packs / "index.json").read_text())["size"]
        crash_months, rows, have = between(meta["min_month"], meta["max_month"]), int(meta["rows"]), months(data)
    except (OSError, ValueError, KeyError, TypeError) as e:
        return [f"no list of files to go by: {type(e).__name__} {e}"]
    need = {"boundaries/borough.geojson", f"{packs}/index.json", f"{packs}/totals/citywide.json"}
    need |= {f"{packs}/{s}/{cut}/{key}.bin" for s, cuts in size.items() for cut, keys in cuts.items() for key in keys}
    need |= {f"{packs}/{s}/m/{month}.bin" for s in ("hurt", "none") for month in crash_months}
    out = [f"{f} is not in the list" for f in sorted(need - set(files))]
    for f, n in files.items():
        is_ = (data / f).stat().st_size if (data / f).is_file() else None
        if not n or is_ != n:
            out.append(f"{f} is {'missing' if is_ is None else f'{is_:,} bytes'}, not {n:,} bytes")
    # months of summonses in neither of NYPD's files (build_summons.py); one the data kept last does have is found by fell()
    layer = data / packs / "summons/meta.json"
    unpublished = json.loads(layer.read_text()).get("not_published", []) if layer.exists() else []
    for what, by in have.items():
        skip = unpublished if what == "summonses" else []
        out += [f"no {what} at all in {m}" for m in between(min(by), max(by)) if not by.get(m) and m not in skip] if by else [f"no {what}"]
    return out if rows > 0 else [*out, "no crashes"]


def fell(new: pathlib.Path, last: pathlib.Path) -> tuple[list[str], list[str]]:
    """What the data kept last has and this one has not: (months that are gone, what is only fewer)."""
    gone, fewer = [], []
    rows, before = (json.loads((d / "meta.json").read_text())["rows"] for d in (new, last))
    if rows * 100 < before * 99:
        fewer.append(f"only {rows} crashes, and {before} in the data kept last")
    now = months(new)
    for what, was in months(last).items():
        *_, prev, newest = [None, *sorted(was)]
        for m, n in was.items():
            if m == newest and n * 2 < was.get(prev, 0):
                continue  # it has just begun: a day more or less is much of it
            have = now.get(what, {}).get(m, 0)
            if not have:
                gone.append(f"no {what} at all in {m}, and {n} in the data kept last")
            elif have * 5 < n * 4:
                fewer.append(f"only {have} {what} in {m}, and {n} in the data kept last")
    return gone, fewer


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--fewer-ok"]
    folder = pathlib.Path(args[0])
    bad, says = problems(folder), "this data is not whole"
    if not bad and len(args) > 1:
        gone, fewer = fell(folder, pathlib.Path(args[1]))
        if "--fewer-ok" in sys.argv:
            for f in fewer:
                print(f"{f}; a person said that is right", file=sys.stderr)
            fewer = []
        bad = gone + fewer
        says = "this data is not kept" + ("" if gone else ". If the City really took these back: gh workflow run data.yml -f fewer_ok=true")
    for b in bad[:8]:
        print(b, file=sys.stderr)
    if bad:
        sys.exit(f"{folder}: {len(bad)} problem(s); {says}")
    print(json.loads((folder / "meta.json").read_text())["rows"])


if __name__ == "__main__":
    main()
