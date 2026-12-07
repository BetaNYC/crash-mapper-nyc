#!/usr/bin/env bash
# Kept so old commands still work: crashes now download through pipeline/fetch_crashes.py (#96),
# which paces requests 2 s apart, honors Retry-After and checks the pages against count(*).
# Usage: fetch_soda.sh SINCE_DATE OUT_DIR
set -euo pipefail
exec uv run "$(dirname "$0")/fetch_crashes.py" "$@"
