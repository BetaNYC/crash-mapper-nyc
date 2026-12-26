#!/usr/bin/env bash
# The site's built data, kept in the GitHub release "data" (#142). A cache can vanish; a release file stays
# until someone deletes it, so the site can go out when the City's servers are down.
#
#   data_store.sh version          a checksum of the code and tables that build the data
#   data_store.sh save FOLDER      keep FOLDER (site/static/data) as a new file, and the last few before it.
#                                  Refused when a file is missing (pipeline/check_data.py), or when it has over 1%
#                                  fewer crashes than the file before it (their number is in the file's name)
#   data_store.sh restore FOLDER   put the newest file made by this version of the code in FOLDER (a new folder)
#
# restore ends with 3 when no file was made by this version: the data must be built first. GitHub not
# answering is never 3, or a bad hour there would start one data build after another.
# Needs gh (GH_TOKEN, GH_REPO), tar and zstd. .github/workflows/data.yml saves, deploy.yml restores.
# It deletes no folders: each run works in a new temporary one, which goes away with the runner.
set -euo pipefail
cd "$(dirname "$0")/.."
RELEASE=data
KEEP=4

version() { # not the tests, the checks, or the scripts whose results are committed
  git ls-files -s pipeline data/reference scripts/data_store.sh |
    grep -vE 'pipeline/(test_|check_|validate|build_codes|fetch_boundaries|fetch_intersections|pick_intersections|pack_history)' |
    git hash-object --stdin | cut -c1-16
}

has_release() { # 0 yes, 3 no; anything else GitHub says is an error (1)
  local said
  said=$(gh release view "$RELEASE" 2>&1 > /dev/null) && return 0
  echo "$said" >&2
  [[ "$said" != *"release not found"* ]] || return 3
  return 1
}

files() { # newest first; only files that arrived whole. No answer from GitHub is an error, not an empty list.
  local all
  all=$(gh release view "$RELEASE" --json assets --jq '.assets[] | select(.state == "uploaded") | .name') || return 1
  grep '^site-data-' <<< "$all" | sort -r || true
}

case "${1:-}" in
  version) version ;;
  save)
    rows=$(python3 pipeline/check_data.py "$2")
    code=0; has_release || code=$?
    if [ "$code" = 3 ]; then
      gh release create "$RELEASE" --latest=false --title "Built data (not a code release)" \
        --notes "The site's data as the nightly job built it. deploy.yml publishes the newest file. Written by .github/workflows/data.yml." >&2
    elif [ "$code" != 0 ]; then exit 1; fi
    kept=$(files)
    # site-data-<when>-<crashes>-<version>.tar.zst
    last=$(head -n 1 <<< "$kept" | cut -d- -f4)
    if [ -n "$last" ] && [ $((rows * 100)) -lt $((last * 99)) ]; then
      echo "only $rows crashes, and $last in the data kept last; this data is not kept. If that is right, delete the files in the release \"$RELEASE\" and run again" >&2
      exit 1
    fi
    tmp=$(mktemp -d)
    name="site-data-$(date -u +%Y%m%dT%H%M%SZ)-$rows-$(version).tar.zst"
    tar -C "$2" -cf - . | zstd -q -T0 -6 -o "$tmp/$name"
    gh release upload "$RELEASE" "$tmp/$name" >&2
    # the oldest go, never the one just checked and kept
    tail -n "+$KEEP" <<< "$kept" | while read -r old; do [ -z "$old" ] || gh release delete-asset "$RELEASE" "$old" --yes >&2; done
    echo "$name"
    ;;
  restore)
    [ ! -e "$2" ] || { echo "$2 is there already; not replacing it" >&2; exit 1; }
    code=0; has_release || code=$?
    [ "$code" = 0 ] || exit "$code"
    v=$(version)
    all=$(files)
    mine=$(grep -- "-$v.tar.zst\$" <<< "$all" || true)
    [ -n "$mine" ] || { echo "no saved data was built by this version of the code ($v)" >&2; exit 3; }
    for name in $mine; do
      tmp=$(mktemp -d)
      mkdir "$tmp/new"
      if gh release download "$RELEASE" -p "$name" -D "$tmp" >&2 && zstd -q -d -c "$tmp/$name" | tar -C "$tmp/new" -xf - && python3 pipeline/check_data.py "$tmp/new" > /dev/null; then
        mkdir -p "$(dirname "$2")"
        mv "$tmp/new" "$2"
        echo "$name"
        exit 0
      fi
      echo "$name did not come back whole; trying the one before it" >&2
    done
    exit 1
    ;;
  *) sed -n '2,15p' "$0" >&2; exit 2 ;;
esac
