#!/usr/bin/env bash
# Download NYC Motor Vehicle Collisions - Crashes (h9gi-nx95) from NYC Open Data, in pages.
# Usage: fetch_soda.sh SINCE_DATE OUT_DIR
set -euo pipefail
SINCE="$1"; OUT="$2"; mkdir -p "$OUT"; rm -f "$OUT"/part-*.csv
LIMIT=50000; OFF=0; i=0
while :; do
  f=$(printf "%s/part-%03d.csv" "$OUT" "$i")
  curl -sfS --retry 5 --retry-delay 10 -G "https://data.cityofnewyork.us/resource/h9gi-nx95.csv" \
    -H "X-App-Token: ${SOCRATA_APP_TOKEN:-}" \
    --data-urlencode "\$where=crash_date >= '${SINCE}'" \
    --data-urlencode "\$order=collision_id" \
    --data-urlencode "\$limit=${LIMIT}" --data-urlencode "\$offset=${OFF}" -o "$f"
  n=$(($(python3 -c "import csv,sys;print(sum(1 for _ in csv.reader(open(sys.argv[1]))))" "$f") - 1))
  echo "page $i offset $OFF rows $n"
  [ "$n" -lt "$LIMIT" ] && break
  OFF=$((OFF+LIMIT)); i=$((i+1))
done
