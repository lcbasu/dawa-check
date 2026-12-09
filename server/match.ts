import { query } from './db.js'
import { batchKey, batchSkeleton, manufacturerKey, saltKey, saltName } from './normalize.js'

export interface CheckInput {
  batch: string
  manufacturer?: string
  product?: string
  salts?: string[]
}

export type BatchVerdict =
  | 'flagged'          // same batch, same maker: this batch failed a government test
  | 'listed'           // same batch number; no maker given to compare
  | 'check_maker'      // same batch number, but the maker on the alert differs
  | 'lookalike'        // a batch that differs only in look-alike characters (0/O, 1/I, 8/B...)
  | 'clear'            // not on any alert we hold

export interface AlertHit {
  id: number
  kind: 'nsq' | 'spurious'
  report_month: string
  product_name: string
  brand_name: string | null
  batch_no: string
  mfg_date: string | null
  expiry_date: string | null
  manufacturer: string
  reason: string | null
  reported_by: string | null
  firm_reply: string | null
  remarks: string | null
  exact_batch: boolean
  maker_similarity: number | null
}

// The code decides, never the model: a verdict comes only from these rules.
const SAME_MAKER = 0.35 // trigram similarity of the cleaned company names

export async function checkBatch(input: CheckInput) {
  const key = batchKey(input.batch)
  if (key.length < 3) return { verdict: 'clear' as BatchVerdict, hits: [] as AlertHit[], reason: 'batch_too_short' }
  const skel = batchSkeleton(input.batch)
  const mkey = input.manufacturer ? manufacturerKey(input.manufacturer) : ''

  const { rows } = await query<AlertHit>(
    `select id, kind, to_char(report_month, 'YYYY-MM') as report_month, product_name, brand_name, batch_no,
            mfg_date, expiry_date, manufacturer, reason, reported_by, firm_reply, remarks,
            batch_key = $1 as exact_batch,
            case when $3 = '' then null else extensions.similarity(manufacturer_key, $3)::float end as maker_similarity
       from public.alerts
      where batch_key = $1 or batch_skeleton = $2
      order by (batch_key = $1) desc, report_month desc
      limit 20`,
    [key, skel, mkey],
  )

  const exact = rows.filter((r) => r.exact_batch)
  const sameMaker = exact.filter((r) => r.maker_similarity !== null && r.maker_similarity >= SAME_MAKER)
  let verdict: BatchVerdict = 'clear'
  if (sameMaker.length) verdict = 'flagged'
  else if (exact.length) verdict = mkey ? 'check_maker' : 'listed'
  else if (rows.length) verdict = 'lookalike'

  // Flagged rows first, then the rest.
  const hits = verdict === 'flagged' ? [...sameMaker, ...rows.filter((r) => !sameMaker.includes(r))] : rows
  return { verdict, hits }
}

export interface BannedHit {
  combination: string
  notification: string
  notified_on: string
  source_url: string
  /** Set when the ban covers only one dosage form, e.g. "injection". */
  dosage_form: string | null
}

/** Is this exact set of salts a combination the government has prohibited? */
export async function checkCombination(salts: string[] = []) {
  const names = [...new Set(salts.map(saltName).filter(Boolean))]
  if (names.length < 2) return { checked: false, banned: [] as BannedHit[], salt_key: saltKey(names) }
  const { rows } = await query<BannedHit>(
    `select combination, notification, to_char(notified_on, 'YYYY-MM-DD') as notified_on, source_url, dosage_form
       from public.banned_fdc where salt_key = $1
      order by dosage_form nulls first`,
    [saltKey(names)],
  )
  return { checked: true, banned: rows, salt_key: saltKey(names) }
}

export async function stats() {
  const { rows } = await query<{
    alerts: string
    nsq: string
    spurious: string
    first_month: string
    last_month: string
    banned: string
    last_sync: string | null
  }>(
    `select count(*)::text as alerts,
            count(*) filter (where kind = 'nsq')::text as nsq,
            count(*) filter (where kind = 'spurious')::text as spurious,
            to_char(min(report_month), 'YYYY-MM') as first_month,
            to_char(max(report_month), 'YYYY-MM') as last_month,
            (select count(*) from public.banned_fdc)::text as banned,
            (select to_char(max(finished_at), 'YYYY-MM-DD"T"HH24:MI"Z"') from public.sync_runs where ok) as last_sync
       from public.alerts`,
  )
  const r = rows[0]
  const years = await query<{ year: number; n: number }>(
    `select extract(year from report_month)::int as year, count(*)::int as n
       from public.alerts group by 1 order by 1`,
  )
  return {
    by_year: years.rows,
    alerts: Number(r.alerts),
    nsq: Number(r.nsq),
    spurious: Number(r.spurious),
    first_month: r.first_month,
    last_month: r.last_month,
    banned_combinations: Number(r.banned),
    last_sync: r.last_sync,
  }
}

export async function recent(limit = 12) {
  const { rows } = await query(
    `select kind, to_char(report_month, 'YYYY-MM') as report_month, product_name, brand_name, batch_no, manufacturer, reason
       from public.alerts order by report_month desc, id desc limit $1`,
    [limit],
  )
  return rows
}
