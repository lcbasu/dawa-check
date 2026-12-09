// What the app says aloud. Fixed templates from each language's catalog; only short, cleaned fields are filled in.
import { langInfo, type Lang } from '../shared/langs.js'
import { DICTS } from '../shared/locales/index.js'
import type { Key } from '../shared/locales/en.js'

export type Verdict = 'flagged' | 'listed' | 'check_maker' | 'lookalike' | 'clear'

export interface SpeechInput {
  lang: Lang
  verdict: Verdict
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

export function speechText(i: SpeechInput): string {
  const d = DICTS[i.lang]
  const vars = { product: tidy(i.product), batch: spell(i.batch), month: monthName(i.month, langInfo(i.lang).locale) }
  const parts = [fill(d[SAY[i.verdict]], vars)]
  if (i.banned) parts.push(d.sayBanned)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}
