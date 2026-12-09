// Alerts that keep watching: when a new CDSCO list arrives, every phone that saved
// one of the new batches gets a Web Push notification. Standard Web Push (VAPID):
// no app store, no phone number, no third-party messaging account.
import webpush from 'web-push'
import { query } from './db.js'
import { batchKey, manufacturerKey } from './normalize.js'
import { DICTS } from '../shared/locales/index.js'
import { langInfo, type Lang } from '../shared/langs.js'

const SAME_MAKER = 0.35 // the same threshold the matcher uses

let configured: boolean | null = null
function ready(): boolean {
  if (configured !== null) return configured
  const pub = process.env.VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  configured = Boolean(pub && priv)
  if (configured) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://github.com/lcbasu/dawa-check', pub!, priv!)
  return configured
}

export const pushPublicKey = () => (ready() ? process.env.VAPID_PUBLIC_KEY! : null)

// The server only ever sends to the push services browsers actually use, so a
// stored "endpoint" can't be turned into a request to an arbitrary host.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/]
export function allowedEndpoint(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(u.hostname))
  } catch {
    return false
  }
}

export interface Subscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export interface WatchItem {
  batch: string
  manufacturer?: string
  label?: string
}

/** Store this phone and replace the list of batches it watches. */
export async function saveWatch(sub: Subscription, lang: Lang, items: WatchItem[]) {
  const { rows } = await query<{ id: string }>(
    `insert into public.watchers (endpoint, p256dh, auth, lang) values ($1, $2, $3, $4)
     on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, updated_at = now()
     returning id`,
    [sub.endpoint, sub.keys.p256dh, sub.keys.auth, lang],
  )
  const id = rows[0].id
  const keep = new Map<string, WatchItem & { bk: string; mk: string }>()
  for (const i of items) {
    const bk = batchKey(i.batch)
    if (bk.length < 3) continue
    const mk = i.manufacturer ? manufacturerKey(i.manufacturer) : ''
    keep.set(`${bk}|${mk}`, { ...i, bk, mk })
  }
  await query('delete from public.watched_batches where watcher_id = $1', [id])
  const list = [...keep.values()]
  if (list.length) {
    const params: unknown[] = [id]
    const values = list.map((i) => {
      params.push(i.bk, i.mk, (i.label ?? '').slice(0, 80) || null)
      const n = params.length
      return `($1, $${n - 2}, $${n - 1}, $${n})`
    })
    await query(`insert into public.watched_batches (watcher_id, batch_key, manufacturer_key, label) values ${values.join(',')}`, params)
  }
  return { watching: list.length }
}

export async function removeWatch(endpoint: string) {
  await query('delete from public.watchers where endpoint = $1', [endpoint])
}

async function send(w: { endpoint: string; p256dh: string; auth: string }, payload: object): Promise<boolean> {
  try {
    await webpush.sendNotification({ endpoint: w.endpoint, keys: { p256dh: w.p256dh, auth: w.auth } }, JSON.stringify(payload), { TTL: 7 * 86_400, urgency: 'high' })
    return true
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode
    // 404/410: the phone unsubscribed or the browser was reset. Forget it.
    if (status === 404 || status === 410) await removeWatch(w.endpoint)
    else console.error(JSON.stringify({ level: 'warn', path: 'push', status, message: (err as Error).message }))
    return false
  }
}

function monthName(m: string, lang: Lang) {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(langInfo(lang).locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '')

/** A test notification to a phone that is already watching. */
export async function sendTest(endpoint: string) {
  if (!ready()) return { sent: false, reason: 'not_configured' }
  const { rows } = await query<{ endpoint: string; p256dh: string; auth: string; lang: Lang }>(
    'select endpoint, p256dh, auth, lang from public.watchers where endpoint = $1',
    [endpoint],
  )
  if (!rows[0]) return { sent: false, reason: 'not_watching' }
  const d = DICTS[rows[0].lang]
  return { sent: await send(rows[0], { title: d.pushTestTitle, body: d.pushTestBody, url: '/#cabinet', tag: 'dawa-test' }) }
}

/** After new alerts are stored: tell every phone that saved one of those batches. Returns notifications sent. */
export async function notifyNewAlerts(alertIds: number[]): Promise<number> {
  if (!alertIds.length || !ready()) return 0
  const { rows } = await query<{
    watcher_id: string; endpoint: string; p256dh: string; auth: string; lang: Lang
    batch_key: string; manufacturer_key: string; label: string | null
    product_name: string; batch_no: string; month: string
  }>(
    `select distinct on (w.id, wb.batch_key) w.id as watcher_id, w.endpoint, w.p256dh, w.auth, w.lang,
            wb.batch_key, wb.manufacturer_key, wb.label, a.product_name, a.batch_no, to_char(a.report_month, 'YYYY-MM') as month
       from public.alerts a
       join public.watched_batches wb on wb.batch_key = a.batch_key
       join public.watchers w on w.id = wb.watcher_id
      where a.id = any($1::bigint[])
        and (wb.manufacturer_key = '' or extensions.similarity(wb.manufacturer_key, a.manufacturer_key) >= $2)
      order by w.id, wb.batch_key, a.report_month desc`,
    [alertIds, SAME_MAKER],
  )
  let sent = 0
  for (const r of rows) {
    const d = DICTS[r.lang]
    const ok = await send(r, {
      title: d.pushTitle,
      body: fill(d.pushBody, { label: r.label || r.product_name, batch: r.batch_no, month: monthName(r.month, r.lang) }),
      url: '/#cabinet',
      tag: `dawa-${r.batch_key}`,
    })
    if (ok) {
      sent++
      await query('update public.watched_batches set notified_at = now() where watcher_id = $1 and batch_key = $2', [r.watcher_id, r.batch_key])
    }
  }
  return sent
}
