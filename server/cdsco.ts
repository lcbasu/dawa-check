import { createHash } from 'node:crypto'
import { query } from './db.js'
import { notifyNewAlerts } from './push.js'
import { batchKey, batchSkeleton, manufacturerKey, reportMonth } from './normalize.js'

// CDSCO's public NSQ alert page (cdsco.gov.in > Notifications > NSQ Alerts)
// loads its table from these endpoints. We read them the same way the page does.
const BASE = 'https://cdscoonline.gov.in/CDSCO'
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

export type Raw = Record<string, string | null | undefined>
export type Kind = 'nsq' | 'spurious'

export interface AlertRow {
  kind: Kind
  report_month: string
  product_name: string
  brand_name: string | null
  batch_no: string
  batch_key: string
  batch_skeleton: string
  mfg_date: string | null
  expiry_date: string | null
  manufacturer: string
  manufacturer_key: string
  reason: string | null
  reported_by: string | null
  reporting_source: string | null
  firm_reply: string | null
  remarks: string | null
  source_hash: string
}

const clean = (v: string | null | undefined) => {
  const s = (v ?? '').replace(/\s+/g, ' ').trim()
  return s && !/^(na|n\/a|nil|-)$/i.test(s) ? s : null
}

export function toRow(kind: Kind, r: Raw): AlertRow | null {
  const batch = clean(r.str_batch_no)
  const month = reportMonth(r.dt_reporting_month_year ?? '')
  const product = clean(r.str_product_name) ?? clean(r.product_name_from_dtl)
  const manufacturer =
    clean(r.str_manufactured_by) ?? clean(r.str_spurious_manufacturer_name) ?? 'Not stated'
  if (!batch || !month || !product || !batchKey(batch)) return null
  return {
    kind,
    report_month: month,
    product_name: product,
    brand_name: clean(r.str_brand_name)?.replace(/^\((.*)\)$/, '$1') ?? null,
    batch_no: batch,
    batch_key: batchKey(batch),
    batch_skeleton: batchSkeleton(batch),
    mfg_date: clean(r.dt_manufacturing_date),
    expiry_date: clean(r.dt_expiry_date),
    manufacturer,
    manufacturer_key: manufacturerKey(manufacturer),
    reason: clean(r.str_nsq_result),
    reported_by: clean(r.str_reported_by_lab_or_state),
    reporting_source: clean(r.str_reporting_source),
    firm_reply: clean(r.str_firm_reply),
    remarks: clean(r.str_nsq_remarks),
    source_hash: createHash('sha256').update(kind + JSON.stringify(r)).digest('hex'),
  }
}

/** Fetch one month of one list. CDSCO's JSON sometimes carries raw control characters, so parse leniently. */
export async function fetchMonth(kind: Kind, year: number, month: number): Promise<Raw[]> {
  const ep = kind === 'nsq' ? 'filteredNsqDrugTable' : 'filteredSpuriousDrugTable'
  const url = `${BASE}/${ep}?month=${MONTHS[month - 1]}-${year}&source=All&tab=${kind}`
  const res = await fetch(url, {
    headers: { 'user-agent': 'dawa-check (open-source; github.com/lcbasu/dawa-check)' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`CDSCO ${kind} ${year}-${month}: HTTP ${res.status}`)
  const text = (await res.text()).replace(/[\u0000-\u001f]+/g, ' ')
  if (!text.trim().startsWith('{')) return [] // a month with no list returns an HTML error page
  return (JSON.parse(text).aaData ?? []) as Raw[]
}

/** Insert new alerts; returns the ids of rows that were not already stored. */
export async function upsert(rows: AlertRow[]): Promise<number[]> {
  if (!rows.length) return []
  const cols = Object.keys(rows[0]) as (keyof AlertRow)[]
  const added: number[] = []
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200)
    const params: unknown[] = []
    const values = chunk
      .map((r) => `(${cols.map((c) => (params.push(r[c]), `$${params.length}`)).join(',')})`)
      .join(',')
    const res = await query<{ id: string }>(
      `insert into public.alerts (${cols.join(',')}) values ${values} on conflict (source_hash) do nothing returning id`,
      params,
    )
    added.push(...res.rows.map((r) => Number(r.id)))
  }
  return added
}

/** Months from `from` to `to` inclusive, as [year, month]. */
export function monthRange(from: string, to: string): [number, number][] {
  const [fy, fm] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  const out: [number, number][] = []
  for (let y = fy, m = fm; y < ty || (y === ty && m <= tm); m === 12 ? (y++, (m = 1)) : m++) out.push([y, m])
  return out
}

/** Pull every month in range for both lists and store new rows. Polite: one request at a time. */
/** Store raw CDSCO rows that an operator fetched elsewhere (see scripts/backfill.sh). Normalisation stays here. */
export async function importRaw(kind: Kind, raw: Raw[]) {
  const rows = raw.map((r) => toRow(kind, r)).filter((r): r is AlertRow => r !== null)
  const ids = await upsert(rows)
  const alerted = await notifyNewAlerts(ids)
  return { seen: raw.length, added: ids.length, alerted }
}

export async function sync(from: string, to: string) {
  const run = await query<{ id: number }>('insert into public.sync_runs default values returning id')
  const runId = run.rows[0].id
  let seen = 0
  const ids: number[] = []
  const errors: string[] = []
  const months = monthRange(from, to)
  for (const [y, m] of months) {
    for (const kind of ['nsq', 'spurious'] as const) {
      try {
        const raw = await fetchMonth(kind, y, m)
        const rows = raw.map((r) => toRow(kind, r)).filter((r): r is AlertRow => r !== null)
        seen += raw.length
        ids.push(...(await upsert(rows)))
      } catch (err) {
        const e = err as Error & { cause?: { code?: string; message?: string } }
        errors.push(`${kind} ${y}-${m}: ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ''}`)
      }
      await new Promise((r) => setTimeout(r, 300))
    }
  }
  await query(
    `update public.sync_runs set finished_at = now(), months = $2, rows_seen = $3, rows_added = $4, ok = $5, note = $6 where id = $1`,
    [runId, months.length, seen, ids.length, errors.length === 0, errors.slice(0, 5).join('; ') || null],
  )
  // Tell every phone watching one of the new batches. A failed push never fails the sync.
  const alerted = await notifyNewAlerts(ids).catch((err) => {
    console.error(JSON.stringify({ level: 'error', path: 'notify', message: (err as Error).message }))
    return 0
  })
  return { months: months.length, seen, added: ids.length, alerted, errors }
}
