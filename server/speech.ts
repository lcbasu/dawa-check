// What the app says aloud. Fixed templates from each language's catalog; only short, cleaned fields are filled in.
import { langInfo, type Lang } from '../shared/langs.js'
import { DICTS } from '../shared/locales/index.js'
import type { Key } from '../shared/locales/en.js'

export type Verdict = 'flagged' | 'listed' | 'check_maker' | 'lookalike' | 'clear'

/** A whole cabinet, spoken as one short summary. Counts and short names only. */
export interface CabinetSpeech {
  total: number
  failed: { product?: string; batch?: string }[]
  check: number
  expired: number
  soon: number
  shared: string[]
  banned: number
}

export interface SpeechInput {
  lang: Lang
  verdict: Verdict | 'cabinet'
  cabinet?: CabinetSpeech
  banned: boolean
  product?: string
  batch?: string
  month?: string
  reason?: string
}

const tidy = (s = '', max = 80) => s.replace(/[<>{}\[\]\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

// Spell a batch code character by character so it is heard clearly.
const spell = (b = '') => tidy(b, 20).split('').filter((ch) => /[A-Za-z0-9]/.test(ch)).join(' ')

function monthName(m = '', locale: string) {
  const [y, mo] = m.split('-').map(Number)
  if (!y || !mo) return ''
  const d = new Date(Date.UTC(y, mo - 1, 1))
  try {
    return d.toLocaleString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
  } catch {
    return d.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  }
}

const SAY: Record<Verdict, Key> = {
  flagged: 'sayFlagged',
  listed: 'sayListed',
  check_maker: 'sayCheckMaker',
  lookalike: 'sayLookalike',
  clear: 'sayClear',
}

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '')

function cabinetText(i: SpeechInput, c: CabinetSpeech): string {
  const d = DICTS[i.lang]
  const n = (x: number) => String(Math.max(0, Math.min(99, Math.floor(x))))
  const parts = [c.total === 1 ? d.sayCabOne : fill(d.sayCabTotal, { n: n(c.total) })]
  for (const f of c.failed.slice(0, 3)) parts.push(fill(d.sayCabFailedItem, { product: tidy(f.product, 60) || d.unnamed, batch: spell(f.batch) }))
  if (c.check > 0) parts.push(fill(d.sayCabCheck, { n: n(c.check) }))
  if (c.expired > 0) parts.push(fill(d.sayCabExpired, { n: n(c.expired) }))
  if (c.soon > 0) parts.push(fill(d.sayCabSoon, { n: n(c.soon) }))
  for (const salt of c.shared.slice(0, 2)) { const s = tidy(salt, 40); parts.push(fill(d.sayCabShared, { salt: s.charAt(0).toUpperCase() + s.slice(1) })) }
  if (c.banned > 0) parts.push(d.sayCabBanned)
  if (!c.failed.length && !c.check && !c.expired) parts.push(d.sayCabClear)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

export function speechText(i: SpeechInput): string {
  if (i.verdict === 'cabinet') return cabinetText(i, i.cabinet ?? { total: 0, failed: [], check: 0, expired: 0, soon: 0, shared: [], banned: 0 })
  const d = DICTS[i.lang]
  const vars = { product: tidy(i.product), batch: spell(i.batch), month: monthName(i.month, langInfo(i.lang).locale) }
  const parts = [fill(d[SAY[i.verdict]], vars)]
  if (i.banned) parts.push(d.sayBanned)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}
