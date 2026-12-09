import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { secureHeaders } from 'hono/secure-headers'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { checkBatch, checkCombination, recent, stats } from './match.js'
import { readLabels } from './label.js'
import { checkCabinet } from './cabinet.js'
import { allowedEndpoint, pushPublicKey, removeWatch, saveWatch, sendTest } from './push.js'
import { speak } from './speak.js'
import { LANG_CODES } from '../shared/langs.js'
import { allow } from './limits.js'
import { importRaw, sync } from './cdsco.js'
import { loadBannedFdc } from './fdc.js'
import { speechText } from './speech.js'

const app = new Hono().basePath('/api')

app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    strictTransportSecurity: 'max-age=63072000; includeSubDomains',
  }),
)

app.onError((err, c) => {
  console.error(JSON.stringify({ level: 'error', path: c.req.path, message: err.message }))
  return c.json({ error: 'internal', message: 'Something went wrong on our side. Please try again.' }, 500)
})

const ipOf = (c: { req: { header: (n: string) => string | undefined } }) =>
  c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'unknown'

app.get('/health', (c) => c.json({ ok: true }))

app.get('/stats', async (c) => {
  c.header('cache-control', 'public, max-age=300')
  return c.json(await stats())
})

app.get('/recent', async (c) => {
  c.header('cache-control', 'public, max-age=300')
  return c.json(await recent(12))
})

const CheckBody = z.object({
  batch: z.string().trim().min(1).max(40),
  manufacturer: z.string().trim().max(200).optional(),
  product: z.string().trim().max(200).optional(),
  salts: z.array(z.string().trim().max(120)).max(12).optional(),
})

app.post('/check', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
  const parsed = CheckBody.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'bad_request', message: 'Enter the batch number printed on the pack.' }, 400)
  const [batch, combination, s] = await Promise.all([
    checkBatch(parsed.data),
    checkCombination(parsed.data.salts),
    stats(),
  ])
  return c.json({ batch, combination, data: { alerts: s.alerts, first_month: s.first_month, last_month: s.last_month, banned_combinations: s.banned_combinations } })
})

const IMAGE_TYPES = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as const

app.post('/read-label', bodyLimit({ maxSize: 4 * 1024 * 1024 }), async (c) => {
  const type = (c.req.header('content-type') ?? '').split(';')[0] as keyof typeof IMAGE_TYPES
  if (!(type in IMAGE_TYPES)) return c.json({ error: 'bad_image', message: 'Send a JPEG, PNG or WebP photo.' }, 415)
  const limit = await allow('read_label', ipOf(c))
  if (!limit.ok)
    return c.json(
      {
        error: 'limit',
        message:
          limit.scope === 'app'
            ? 'Photo reading is paused for today to keep this free service within budget. Type the batch number instead.'
            : 'You have reached today’s photo limit. You can still type the batch number.',
      },
      429,
    )
  const bytes = new Uint8Array(await c.req.arrayBuffer())
  if (bytes.length < 1000) return c.json({ error: 'bad_image', message: 'That photo looks empty. Try again.' }, 400)
  try {
    return c.json({ items: await readLabels(bytes, IMAGE_TYPES[type]) })
  } catch (err) {
    console.error(JSON.stringify({ level: 'warn', path: '/read-label', message: (err as Error).message }))
    return c.json({ error: 'unreadable', message: 'We could not read that label. Try a sharper, closer photo, or type the batch number.' }, 422)
  }
})

const Count = z.number().int().min(0).max(99)
const SpeakBody = z.object({
  lang: z.enum(LANG_CODES),
  verdict: z.enum(['flagged', 'listed', 'check_maker', 'lookalike', 'clear', 'cabinet']),
  cabinet: z
    .object({
      total: Count,
      failed: z.array(z.object({ product: z.string().max(120).optional(), batch: z.string().max(40).optional() })).max(3),
      check: Count,
      expired: Count,
      soon: Count,
      shared: z.array(z.string().max(60)).max(2),
      banned: Count,
    })
    .optional(),
  banned: z.boolean().default(false),
  product: z.string().max(120).optional(),
  batch: z.string().max(40).optional(),
  month: z.string().max(7).optional(),
  reason: z.string().max(400).optional(),
})

const CabinetBody = z.object({
  items: z
    .array(
      z.object({
        id: z.string().max(40),
        batch: z.string().trim().max(40).optional(),
        manufacturer: z.string().trim().max(200).optional(),
        product: z.string().trim().max(200).optional(),
        salts: z.array(z.string().trim().max(120)).max(12).optional(),
        expiry: z.string().trim().max(20).optional(),
      }),
    )
    .min(1)
    .max(40),
})

app.post('/cabinet/check', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
  const parsed = CabinetBody.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'bad_request' }, 400)
  const [result, s] = await Promise.all([checkCabinet(parsed.data.items), stats()])
  return c.json({ ...result, data: { alerts: s.alerts, first_month: s.first_month, last_month: s.last_month, banned_combinations: s.banned_combinations } })
})

// ---- Alerts that keep watching (Web Push) ----
app.get('/push/key', (c) => c.json({ key: pushPublicKey() }))

const Sub = z.object({ endpoint: z.string().url().max(800).refine(allowedEndpoint), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) })
const WatchBody = z.object({
  subscription: Sub,
  lang: z.enum(LANG_CODES),
  items: z.array(z.object({ batch: z.string().max(40), manufacturer: z.string().max(200).optional(), label: z.string().max(120).optional() })).max(60),
})

app.post('/watch', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
  if (!pushPublicKey()) return c.json({ error: 'not_configured', message: 'Alerts are not set up on this server.' }, 503)
  const parsed = WatchBody.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'bad_request' }, 400)
  const limit = await allow('watch', ipOf(c))
  if (!limit.ok) return c.json({ error: 'limit', message: 'Too many changes today. Try again tomorrow.' }, 429)
  return c.json(await saveWatch(parsed.data.subscription, parsed.data.lang, parsed.data.items))
})

app.post('/watch/remove', bodyLimit({ maxSize: 2 * 1024 }), async (c) => {
  const parsed = z.object({ endpoint: z.string().max(800) }).safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'bad_request' }, 400)
  await removeWatch(parsed.data.endpoint)
  return c.json({ ok: true })
})

app.post('/watch/test', bodyLimit({ maxSize: 2 * 1024 }), async (c) => {
  const parsed = z.object({ endpoint: z.string().max(800) }).safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'bad_request' }, 400)
  const limit = await allow('push_test', ipOf(c))
  if (!limit.ok) return c.json({ error: 'limit', message: 'That’s enough test alerts for today.' }, 429)
  return c.json(await sendTest(parsed.data.endpoint))
})

app.post('/speak', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
  const parsed = SpeakBody.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'bad_request' }, 400)
  const limit = await allow('speak', ipOf(c))
  if (!limit.ok) return c.json({ error: 'limit', message: 'Voice is paused for today. The written result is below.' }, 429)
  // The server writes what is spoken from fixed templates, so this route can't be used as a free text-to-speech service.
  const audio = await speak(speechText(parsed.data), parsed.data.lang)
  return c.body(audio as unknown as ArrayBuffer, 200, { 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=86400' })
})

// ---- Operator routes: refresh data. Bearer token from the SYNC_TOKEN secret. ----
const authorized = (header: string | undefined) => {
  const token = process.env.SYNC_TOKEN
  if (!token || !header?.startsWith('Bearer ')) return false
  const a = Buffer.from(header.slice(7))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

app.post('/admin/sync', async (c) => {
  if (!authorized(c.req.header('authorization'))) return c.json({ error: 'unauthorized' }, 401)
  const now = new Date()
  const back = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1))
  const from = c.req.query('from') ?? `${back.getUTCFullYear()}-${back.getUTCMonth() + 1}`
  const to = c.req.query('to') ?? `${now.getUTCFullYear()}-${now.getUTCMonth() + 1}`
  if (!/^\d{4}-\d{1,2}$/.test(from) || !/^\d{4}-\d{1,2}$/.test(to)) return c.json({ error: 'bad_range' }, 400)
  return c.json(await sync(from, to))
})

// CDSCO refuses connections from outside India, so a deployment hosted elsewhere can't pull.
// An operator on an Indian network fetches the same public JSON and pushes the raw rows here.
const ImportBody = z.object({
  kind: z.enum(['nsq', 'spurious']),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.null()]))).max(2000),
})

app.post('/admin/import', bodyLimit({ maxSize: 4 * 1024 * 1024 }), async (c) => {
  if (!authorized(c.req.header('authorization'))) return c.json({ error: 'unauthorized' }, 401)
  const parsed = ImportBody.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'bad_request' }, 400)
  return c.json(await importRaw(parsed.data.kind, parsed.data.rows))
})

app.post('/admin/load-fdc', async (c) => {
  if (!authorized(c.req.header('authorization'))) return c.json({ error: 'unauthorized' }, 401)
  return c.json(await loadBannedFdc())
})

app.notFound((c) => c.json({ error: 'not_found' }, 404))

export default app

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? '0.0.0.0' }, () =>
  console.log(JSON.stringify({ level: 'info', message: `api listening on ${port}` })),
)
