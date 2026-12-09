// Pure normalisation helpers, shared by the sync, the matcher and the tests.

/** Upper-case, letters and digits only: "AT-2601/081 a" -> "AT2601081A". */
export function batchKey(raw: string): string {
  return (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

// Characters that a camera, a worn print or a tired eye mix up.
const LOOKALIKE: Record<string, string> = {
  O: '0', Q: '0', D: '0',
  I: '1', L: '1', T: '1',
  Z: '2',
  S: '5',
  G: '6',
  B: '8',
}

/** batchKey with look-alike characters folded, so "B0S25OO3" and "BDS25003" meet. */
export function batchSkeleton(raw: string): string {
  return batchKey(raw).replace(/[A-Z]/g, (c) => LOOKALIKE[c] ?? c)
}

const COMPANY_NOISE =
  /\b(m\/s\.?|messrs\.?|pvt\.?|private|ltd\.?|limited|llp|inc\.?|co\.?|company|corp(oration)?|industries|industry|pharmaceuticals?|pharma|laboratories|laboratory|labs?|healthcare|lifesciences?|life sciences?|biotech|bio-tech|remedies|formulations?|drugs?|and|&)\b/g

/** "Orchid Bio-Tech Ltd., 65, Peerpura..." -> "orchid". Only the company name, without the address or legal suffixes. */
export function manufacturerKey(raw: string): string {
  const name = (raw ?? '').split(/,|\(|\bplot\b|\bvill(age)?\.?\b|\bkhasra\b/i)[0]
  return name
    .toLowerCase()
    .replace(COMPANY_NOISE, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
}

/** "OCT-2026" -> "2026-10-01" */
export function reportMonth(raw: string): string | null {
  const m = /^([A-Za-z]{3})[a-z]*[-\s]+(\d{4})$/.exec((raw ?? '').trim())
  if (!m) return null
  const mo = MONTHS[m[1].toUpperCase()]
  return mo ? `${m[2]}-${String(mo).padStart(2, '0')}-01` : null
}

// Salt forms and pharmacopoeia marks that don't change which drug it is.
const SALT_NOISE =
  /\b(ip|bp|usp|ep|jp|hydrochloride|hcl|hydrobromide|hbr|maleate|sodium|potassium|calcium|magnesium|citrate|sulphate|sulfate|phosphate|acetate|tartrate|succinate|fumarate|besylate|besilate|mesylate|mesilate|dihydrate|monohydrate|trihydrate|anhydrous|hyclate|dipropionate|propionate|bitartrate|bromide|nitrate|lactate|gluconate|valerate|furoate|micronised|micronized|eq\.?|equivalent|to|as|injection|syrup|tablets?|capsules?|dispersible|suspension|drops|cream|ointment|gel|lotion|oral|solution|for|human|use|enteric|coated|sustained|release|sr|er|dt|kit|combikit|of|and|with|per|ml)\b/g

const SYNONYMS: Record<string, string> = {
  acetaminophen: 'paracetamol',
  chlorphenamine: 'chlorpheniramine',
  salbutamol: 'salbutamol',
  albuterol: 'salbutamol',
  'vitamin c': 'ascorbic acid',
  'lactic acid bacillus': 'lactic acid bacillus',
  'lactobacillus sporogenes': 'lactic acid bacillus',
  chlopheniramine: 'chlorpheniramine',
  phenyephrine: 'phenylephrine',
  guaiphenesin: 'guaifenesin',
  dextromethophan: 'dextromethorphan',
  ammomium: 'ammonium',
  cyanocobalamin: 'vitamin b12',
  'methylcobalamin': 'methylcobalamin',
  'alpha tocopherol': 'vitamin e',
  'alphatocopherol': 'vitamin e',
  tocopherol: 'vitamin e',
}

/** "Chlorpheniramine Maleate IP 2mg" -> "chlorpheniramine" */
export function saltName(raw: string): string {
  const base = (raw ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\d+(\.\d+)?\s*(mg|mcg|µg|g|ml|iu|%|w\/v|w\/w|v\/v|lakh|million|m)\b/g, ' ')
  const tidy = (x: string) => x.replace(/[^a-z0-9 ]/g, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim()
  let s = tidy(base.replace(SALT_NOISE, ' '))
  // A salt that is all "noise" words (Sodium Citrate, Calcium Carbonate) is itself the active: keep it.
  if (!s) s = tidy(base.replace(/\b(ip|bp|usp|ep|jp|syrup|injection|tablets?|for|human|use)\b/g, ' '))
  return SYNONYMS[s] ?? s
}

/** Sorted, de-duplicated salt names joined with "+": the key a banned combination is stored under. */
export function saltKey(salts: string[]): string {
  return [...new Set(salts.map(saltName).filter(Boolean))].sort().join('+')
}

/**
 * Expiry as printed -> "YYYY-MM". Indian packs print "04/2028", "04/28", "APR-2028", "Apr.28", "EXP 04 2028".
 * A medicine expires at the end of the printed month.
 */
export function expiryMonth(raw: string | null | undefined): string | null {
  const s = (raw ?? '').toUpperCase().replace(/\b(EXP(IRY)?|USE BEFORE|BEST BEFORE|DATE)\b\.?:?/g, ' ').trim()
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y))
  const ok = (y: number, m: number) => (m >= 1 && m <= 12 && y >= 2000 && y <= 2099 ? `${y}-${String(m).padStart(2, '0')}` : null)
  let m = /^(?:\d{1,2}[\/\-. ])?(\d{1,2})\s*[\/\-. ]\s*(\d{4}|\d{2})$/.exec(s)
  if (m) return ok(year(m[2]), Number(m[1]))
  m = /^([A-Z]{3})[A-Z]*\.?\s*[\/\-. ]?\s*(\d{4}|\d{2})$/.exec(s)
  if (m && MONTHS[m[1]]) return ok(year(m[2]), MONTHS[m[1]])
  return null
}

/** 'expired' after the printed month ends; 'soon' if it ends within `days`; otherwise 'ok'. */
export function expiryStatus(month: string | null, today = new Date(), days = 30): 'expired' | 'soon' | 'ok' | 'unknown' {
  if (!month) return 'unknown'
  const [y, m] = month.split('-').map(Number)
  const end = Date.UTC(y, m, 1) // first instant after the expiry month
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  if (now >= end) return 'expired'
  return end - now <= days * 86_400_000 ? 'soon' : 'ok'
}
