// Every catalog, loaded eagerly. The server needs all of them to write what is spoken;
// the browser loads one at a time through src/i18n.ts instead.
import type { Lang } from '../langs.js'
import en, { type Dict } from './en.js'
import hi from './hi.js'

export const DICTS: Record<Lang, Dict> = { en, hi }
