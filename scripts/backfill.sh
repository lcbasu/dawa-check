#!/usr/bin/env bash
# Load the banned-combination list and every CDSCO alert since Jan 2019 into a deployed environment.
# The app pulls from CDSCO itself, a quarter per request. CDSCO refuses connections from outside India,
# so this needs the app hosted in an Indian region (ap-south-1). Hosting elsewhere? Use
# scripts/push-alerts.ts from an Indian network instead.
#   SYNC_TOKEN=... ./scripts/backfill.sh https://<your-app-url>
set -euo pipefail
URL="${1:?usage: backfill.sh <app-url>}"; URL="${URL%/}"
: "${SYNC_TOKEN:?set SYNC_TOKEN}"
H="Authorization: Bearer $SYNC_TOKEN"
curl -fsS -X POST -H "$H" "$URL/api/admin/load-fdc"; echo
Y=$(date -u +%Y)
for y in $(seq 2019 "$Y"); do
  for q in "1:3" "4:6" "7:9" "10:12"; do
    out=$(curl -fsS -m 120 -X POST -H "$H" "$URL/api/admin/sync?from=$y-${q%%:*}&to=$y-${q##*:}")
    echo "$y-${q%%:*}..${q##*:}: $out" | cut -c1-200
    case "$out" in *'"errors":[]'*) ;; *) echo "CDSCO errors above. Hosted outside India? See scripts/push-alerts.ts." >&2; exit 1;; esac
  done
done
curl -fsS "$URL/api/stats"; echo
