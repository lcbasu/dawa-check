import { pool } from './db.js'
import { saltKey, saltName } from './normalize.js'
import banned from '../data/banned-fdc.json' with { type: 'json' }

const FORMS = /\b(injection|injectable|infusion|dispersible tablets?|syrup|suspension|oral liquid|drops|cream|ointment|gel|lotion|inhaler|rotacaps?|spray|kit|soap|shampoo|powder)\b/i

/** The dosage form a prohibition names, if any: "Nimesulide + Paracetamol injection" -> "injection". */
export function dosageForm(combination: string): string | null {
  const m = FORMS.exec(combination)
  return m ? m[1].toLowerCase() : null
}

interface Item {
  combination: string
  notification: string
  notified_on: string
  source_url: string
}

/**
 * Replace the prohibited-combination table with data/banned-fdc.json, in one transaction.
 * The file is the source of truth: a ban that is lifted is removed from the file and disappears here too.
 */
export async function loadBannedFdc() {
  const items = (banned as { items: Item[] }).items
  const client = await (await pool()).connect()
  let added = 0
  try {
    await client.query('begin')
    await client.query('delete from public.banned_fdc')
    for (const it of items) {
      const salts = [...new Set(it.combination.split('+').map(saltName).filter(Boolean))].sort()
      if (salts.length < 2) continue
      const res = await client.query(
        `insert into public.banned_fdc (combination, salts, salt_key, notification, notified_on, source_url, dosage_form)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict (salt_key, coalesce(dosage_form, '')) do nothing`,
        [it.combination, salts, saltKey(salts), it.notification, it.notified_on, it.source_url, dosageForm(it.combination)],
      )
      added += res.rowCount ?? 0
    }
    await client.query('commit')
  } catch (err) {
    await client.query('rollback')
    throw err
  } finally {
    client.release()
  }
  return { items: items.length, loaded: added }
}
