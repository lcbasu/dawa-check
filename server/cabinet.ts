// The medicine cabinet: every pack a family has, checked together.
// Plain rules only. The model reads labels; it never decides anything here.
import { checkBatch, checkCombination, type AlertHit, type BannedHit, type BatchVerdict } from './match.js'
import { expiryMonth, expiryStatus, saltName } from './normalize.js'

export interface CabinetItemIn {
  id: string
  batch?: string
  manufacturer?: string
  product?: string
  salts?: string[]
  expiry?: string
}

export interface CabinetItemOut {
  id: string
  verdict: BatchVerdict | 'no_batch'
  hits: AlertHit[]
  banned: BannedHit[]
  expiry: { month: string | null; status: 'expired' | 'soon' | 'ok' | 'unknown' }
  salts: string[]
}

export interface Shared {
  salt: string
  ids: string[]
}

export async function checkCabinet(items: CabinetItemIn[], today = new Date()) {
  const out: CabinetItemOut[] = await Promise.all(
    items.map(async (i) => {
      const [batch, combo] = await Promise.all([
        i.batch?.trim() ? checkBatch({ batch: i.batch, manufacturer: i.manufacturer }) : null,
        checkCombination(i.salts ?? []),
      ])
      const month = expiryMonth(i.expiry)
      return {
        id: i.id,
        verdict: batch ? batch.verdict : ('no_batch' as const),
        hits: batch ? batch.hits.slice(0, 3) : [],
        // Only bans that cover every dosage form count as a warning here.
        banned: combo.banned.filter((b) => !b.dosage_form),
        expiry: { month, status: expiryStatus(month, today) },
        salts: [...new Set((i.salts ?? []).map(saltName).filter(Boolean))],
      }
    }),
  )

  // The same active ingredient in two different packs: the commonest way to take a double dose by accident.
  const bySalt = new Map<string, string[]>()
  for (const o of out) for (const s of o.salts) bySalt.set(s, [...(bySalt.get(s) ?? []), o.id])
  const shared: Shared[] = [...bySalt].filter(([, ids]) => ids.length > 1).map(([salt, ids]) => ({ salt, ids }))

  const count = (f: (o: CabinetItemOut) => boolean) => out.filter(f).length
  const summary = {
    total: out.length,
    failed: count((o) => o.verdict === 'flagged' || o.verdict === 'listed'),
    check: count((o) => o.verdict === 'check_maker' || o.verdict === 'lookalike'),
    expired: count((o) => o.expiry.status === 'expired'),
    soon: count((o) => o.expiry.status === 'soon'),
    banned: count((o) => o.banned.length > 0),
    shared: shared.length,
  }
  return { items: out, shared, summary }
}
