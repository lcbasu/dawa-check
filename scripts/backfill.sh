#!/usr/bin/env bash
# Load the banned-combination list and every CDSCO alert since Jan 2019 into a deployed environment.
# Alerts are fetched from THIS machine and pushed to the app, because CDSCO refuses connections from
# outside India (a deployment in us-east-1 can't reach it). Run it from a network in India.
#   SYNC_TOKEN=... ./scripts/backfill.sh https://<your-app-url>
set -euo pipefail
URL="${1:?usage: backfill.sh <app-url>}"; URL="${URL%/}"
: "${SYNC_TOKEN:?set SYNC_TOKEN}"
curl -fsS -X POST -H "Authorization: Bearer $SYNC_TOKEN" "$URL/api/admin/load-fdc"; echo
npx tsx "$(dirname "$0")/push-alerts.ts" "$URL"
curl -fsS "$URL/api/stats"; echo
