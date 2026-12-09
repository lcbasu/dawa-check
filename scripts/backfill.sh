#!/usr/bin/env bash
# Load every CDSCO alert since Jan 2019 and the banned-combination list into a deployed environment.
#   SYNC_TOKEN=... ./scripts/backfill.sh https://<your-app-url>
set -euo pipefail
URL="${1:?usage: backfill.sh <app-url>}"; URL="${URL%/}"
: "${SYNC_TOKEN:?set SYNC_TOKEN}"
H="Authorization: Bearer $SYNC_TOKEN"
curl -fsS -X POST -H "$H" "$URL/api/admin/load-fdc"; echo
Y=$(date -u +%Y)
for y in $(seq 2019 "$Y"); do
  for half in "1:6" "7:12"; do
    curl -fsS -m 290 -X POST -H "$H" "$URL/api/admin/sync?from=$y-${half%%:*}&to=$y-${half##*:}"; echo
  done
done
curl -fsS "$URL/api/stats"; echo
