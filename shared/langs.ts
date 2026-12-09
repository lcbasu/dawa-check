// The languages Dawa Check speaks: the Indian languages Amazon Polly has a voice for.

export const LANGS = [
  { code: 'en', native: 'English', english: 'English', locale: 'en-IN', voice: 'polly', script: 'latin' },
  { code: 'hi', native: 'हिन्दी', english: 'Hindi', locale: 'hi-IN', voice: 'polly', script: 'deva' },
] as const

export type Lang = (typeof LANGS)[number]['code']
export const LANG_CODES = LANGS.map((l) => l.code) as unknown as readonly [Lang, ...Lang[]]
export const langInfo = (code: Lang) => LANGS.find((l) => l.code === code)!
export const isLang = (s: string): s is Lang => LANGS.some((l) => l.code === s)
