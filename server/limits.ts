import { createHash } from 'node:crypto'
import { query } from './db.js'

// A public URL that calls paid AI services needs a ceiling. Each caller gets a
// daily allowance, and the whole app has a daily cap, so the worst case is a
// known, small bill. Callers are counted by a salted hash, never their raw IP.
const LIMITS = {
  read_label: { perCaller: Number(process.env.LIMIT_READS_PER_CALLER ?? 25), global: Number(process.env.LIMIT_READS_PER_DAY ?? 1500) },
  speak: { perCaller: Number(process.env.LIMIT_SPEAK_PER_CALLER ?? 60), global: Number(process.env.LIMIT_SPEAK_PER_DAY ?? 4000) },
  watch: { perCaller: 50, global: 20000 },
  push_test: { perCaller: 5, global: 2000 },
} as const

export type Action = keyof typeof LIMITS

const salt = process.env.RATE_LIMIT_SALT ?? 'dawa-check'

export function callerBucket(ip: string): string {
  const day = new Date().toISOString().slice(0, 10)
  return createHash('sha256').update(`${salt}:${day}:${ip}`).digest('hex').slice(0, 24)
}

/** Count this call; return false when the caller or the app is over today's limit. */
export async function allow(action: Action, ip: string): Promise<{ ok: boolean; scope?: 'caller' | 'app' }> {
  const { rows } = await query<{ bucket: string; count: number }>(
    `insert into public.usage_counters (day, bucket, action, count)
       values (current_date, $1, $2, 1), (current_date, 'global', $2, 1)
     on conflict (day, bucket, action) do update set count = public.usage_counters.count + 1
     returning bucket, count`,
    [callerBucket(ip), action],
  )
  const caller = rows.find((r) => r.bucket !== 'global')?.count ?? 0
  const all = rows.find((r) => r.bucket === 'global')?.count ?? 0
  if (all > LIMITS[action].global) return { ok: false, scope: 'app' }
  if (caller > LIMITS[action].perCaller) return { ok: false, scope: 'caller' }
  return { ok: true }
}
