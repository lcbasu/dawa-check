// Fetch CDSCO's public alert JSON from this machine and push the raw rows to a deployed Dawa Check.
// Run it from a network in India: CDSCO refuses connections from most other places, including AWS us-east-1.
//   SYNC_TOKEN=... npx tsx scripts/push-alerts.ts https://<your-app-url> [from YYYY-M] [to YYYY-M]
import { fetchMonth, monthRange } from '../server/cdsco.js'

const [url, fromArg, toArg] = process.argv.slice(2)
const token = process.env.SYNC_TOKEN
if (!url || !token) {
  console.error('usage: SYNC_TOKEN=... npx tsx scripts/push-alerts.ts <app-url> [from YYYY-M] [to YYYY-M]')
  process.exit(2)
}
const now = new Date()
const from = fromArg ?? '2019-1'
const to = toArg ?? `${now.getUTCFullYear()}-${now.getUTCMonth() + 1}`
const base = url.replace(/\/$/, '')

let seen = 0
let added = 0
const failed: string[] = []
for (const [y, m] of monthRange(from, to)) {
  for (const kind of ['nsq', 'spurious'] as const) {
    try {
      const rows = (await fetchMonth(kind, y, m)).map((r) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? null : String(v)])),
      )
      if (rows.length) {
        const res = await fetch(`${base}/api/admin/import`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ kind, rows }),
        })
        if (!res.ok) throw new Error(`import HTTP ${res.status}`)
        const r = (await res.json()) as { seen: number; added: number }
        seen += r.seen
        added += r.added
      }
      process.stdout.write(`${y}-${String(m).padStart(2, '0')} ${kind}: ${rows.length}\n`)
    } catch (err) {
      failed.push(`${kind} ${y}-${m}: ${(err as Error).message}`)
    }
    await new Promise((r) => setTimeout(r, 300))
  }
}
console.log(JSON.stringify({ seen, added, failed }))
process.exit(failed.length ? 1 : 0)
