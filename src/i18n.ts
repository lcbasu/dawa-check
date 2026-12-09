// The app's two languages, English and Hindi: the Indian languages Amazon Polly can speak.
// Catalogs live in shared/locales so the server writes spoken answers from the same words.
import { DICTS } from '../shared/locales/index.js'

export type { Lang } from '../shared/langs.js'
export type { Dict } from '../shared/locales/en.js'
export const T = DICTS
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''))
