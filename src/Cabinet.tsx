// The medicine cabinet: review what the photo held, see every medicine checked together,
// and turn on alerts so each new CDSCO list is checked against them.
import { useEffect, useMemo, useState } from 'react'
import { api, ApiError, type CabinetItemResult, type CabinetResult } from './api'
import { blankItem, cabinet, currentSubscription, itemName, pushSupport, subscribe, useCabinet, type CabItem, type PushSupport } from './store'
import { fill, type Dict, type Lang } from './i18n'
import { CameraIcon, Listen, Mark, SectionHead, company, fmtMonth, num, type Tone } from './ui'

const SOURCE_NSQ = 'https://cdsco.gov.in/opencms/opencms/en/Notifications/nsq-drugs/'

/* ---------- Review: what Nova read, one editable card per pack ---------- */

export function Review({ t, photo, initial, onRetake, onSave }: { t: Dict; photo?: string; initial: CabItem[]; onRetake: () => void; onSave: (items: CabItem[]) => void }) {
  const [items, setItems] = useState<CabItem[]>(() => (initial.length ? initial : [blankItem()]))
  const found = initial.length
  const set = (id: string, patch: Partial<CabItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const ready = items.filter((i) => i.batch.trim() || i.product.trim())

  return (
    <section className="review">
      {photo && (
        <div className="photo-row">
          <img src={photo} alt="" />
          <button className="text-btn" onClick={onRetake}>{t.retake}</button>
        </div>
      )}
      <h1>{found === 0 ? t.cabEmpty : found === 1 ? t.reviewTitleOne : fill(t.reviewTitle, { n: found })}</h1>
      <p className="sub">{found === 0 ? t.reviewNone : t.reviewHint}</p>

      <form
        className="edits"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready.length) onSave(ready)
        }}
      >
        {items.map((it, i) => (
          <fieldset key={it.id} className="paper edit">
            <legend className="sr">{it.product || `${t.unnamed} ${i + 1}`}</legend>
            <div className="edit-head">
              <span className="edit-no">{String(i + 1).padStart(2, '0')}</span>
              <input className="edit-name" value={it.product} onChange={(e) => set(it.id, { product: e.target.value })} placeholder={t.product} aria-label={t.product} maxLength={120} />
              {items.length > 1 && (
                <button type="button" className="text-btn" onClick={() => setItems((xs) => xs.filter((x) => x.id !== it.id))}>{t.removeItem}</button>
              )}
            </div>
            <label>
              <span>{t.batch}</span>
              <input className="code big-input" value={it.batch} onChange={(e) => set(it.id, { batch: e.target.value.toUpperCase() })} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={40} />
            </label>
            <div className="edit-row">
              <label>
                <span>{t.maker} <em>{t.optional}</em></span>
                <input value={it.manufacturer} onChange={(e) => set(it.id, { manufacturer: e.target.value })} placeholder={t.makerPh} maxLength={200} />
              </label>
              <label>
                <span>{t.expiry}</span>
                <input className="code" value={it.expiry} onChange={(e) => set(it.id, { expiry: e.target.value })} placeholder={t.expiryPh} maxLength={20} />
              </label>
            </div>
            <label>
              <span>{t.salts} <em>{t.saltsHint}</em></span>
              <textarea rows={2} value={it.salts.join('\n')} onChange={(e) => set(it.id, { salts: e.target.value.split('\n') })} />
            </label>
          </fieldset>
        ))}
        <button type="button" className="text-btn add-hand" onClick={() => setItems((xs) => [...xs, blankItem()])}>+ {t.addManual}</button>
        <button className="primary" disabled={!ready.length}>
          {ready.length === 1 ? t.addOne : fill(t.addAll, { n: ready.length })}
        </button>
        <p className="note center">{t.savedHere}</p>
      </form>
    </section>
  )
}

/* ---------- The cabinet ---------- */

interface Pill { tone: Tone | 'neutral'; text: string }

function pillsFor(t: Dict, lang: Lang, r: CabinetItemResult, sharedWith: string[]): Pill[] {
  const p: Pill[] = []
  const top = r.hits[0]
  if (r.verdict === 'flagged' || r.verdict === 'listed') p.push({ tone: 'bad', text: top?.kind === 'spurious' ? t.stFake : t.stFailed })
  else if (r.verdict === 'check_maker') p.push({ tone: 'warn', text: t.stCheckMaker })
  else if (r.verdict === 'lookalike') p.push({ tone: 'warn', text: t.stLookalike })
  if (r.banned.length) p.push({ tone: 'bad', text: t.stBanned })
  if (r.expiry.status === 'expired') p.push({ tone: 'bad', text: fill(t.stExpired, { m: fmtMonth(r.expiry.month ?? undefined, lang) }) })
  else if (r.expiry.status === 'soon') p.push({ tone: 'warn', text: fill(t.stSoon, { m: fmtMonth(r.expiry.month ?? undefined, lang) }) })
  if (sharedWith.length) p.push({ tone: 'warn', text: fill(t.stShared, { other: sharedWith.join(', ') }) })
  if (!p.length) p.push(r.verdict === 'no_batch' ? { tone: 'neutral', text: t.stNoBatch } : { tone: 'good', text: t.stOk })
  return p
}

const worst = (ps: Pill[]): Tone | 'neutral' =>
  ps.some((x) => x.tone === 'bad') ? 'bad' : ps.some((x) => x.tone === 'warn') ? 'warn' : ps.some((x) => x.tone === 'good') ? 'good' : 'neutral'

export function CabinetView({ t, lang, onScan, onType }: { t: Dict; lang: Lang; onScan: () => void; onType: () => void }) {
  const items = useCabinet()
  const [result, setResult] = useState<CabinetResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [watching, setWatching] = useState(false)
  const sig = JSON.stringify(items.map((i) => [i.id, i.batch, i.manufacturer, i.salts, i.expiry]))

  useEffect(() => {
    if (!items.length) return setResult(null)
    let live = true
    setLoading(true)
    setErr(null)
    api
      .cabinet(items.map((i) => ({ id: i.id, batch: i.batch || undefined, manufacturer: i.manufacturer || undefined, product: i.product || undefined, salts: i.salts.filter(Boolean), expiry: i.expiry || undefined })))
      .then((r) => live && setResult(r))
      .catch((e) => live && setErr(e instanceof ApiError && e.status === 0 ? t.offline : t.errorGeneric))
      .finally(() => live && setLoading(false))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])
  const rows = useMemo(() => {
    if (!result) return []
    return result.items
      .filter((r) => byId.has(r.id))
      .map((r) => {
        const it = byId.get(r.id)!
        const sharedWith = result.shared.filter((s) => s.ids.includes(r.id)).flatMap((s) => s.ids.filter((x) => x !== r.id)).map((x) => itemName(byId.get(x)!, t.unnamed))
        const pills = pillsFor(t, lang, r, [...new Set(sharedWith)])
        return { it, r, pills, tone: worst(pills) }
      })
      .sort((a, b) => rank(a.tone) - rank(b.tone))
  }, [result, byId, t, lang])

  if (!items.length) {
    return (
      <section className="cabinet empty">
        <p className="eyebrow">{t.cabKicker}</p>
        <h1>{t.cabEmpty}</h1>
        <p className="sub">{t.cabEmptySub}</p>
        <div className="cab-actions">
          <button className="primary scan-big" onClick={onScan}><CameraIcon /> {t.scanCta}</button>
          <button className="pill-btn" onClick={onType}>{t.typeOne}</button>
        </div>
      </section>
    )
  }

  const attn = rows.filter((x) => x.tone === 'bad' || x.tone === 'warn').length
  const tone: Tone = rows.some((x) => x.tone === 'bad') ? 'bad' : attn ? 'warn' : 'good'
  const s = result?.summary
  const failed = rows.filter((x) => x.r.verdict === 'flagged' || x.r.verdict === 'listed')

  return (
    <section className="cabinet" aria-live="polite" aria-busy={loading}>
      <p className="eyebrow">{t.cabKicker}</p>
      {!result && loading && <h1 className="loading">{t.checking}…</h1>}
      {err && <p className="notice inline" role="alert">{err}</p>}

      {result && s && (
        <>
          <div className={`verdict-card ${tone}`}>
            <div className="vc-top">
              <Mark tone={tone} size={58} />
              <p className="batch-echo">{fill(t.heroSheetTitle, { n: num(items.length, lang) })} · {t.savedHere}</p>
            </div>
            <h1>
              {attn === 0
                ? items.length === 1 ? t.cabGoodOne : fill(t.cabGood, { n: num(items.length, lang) })
                : attn === 1 ? t.cabAttnOne : fill(t.cabAttn, { n: num(attn, lang) })}
            </h1>
            <p className="sub">{watching ? t.cabSubWatching : t.cabSubIdle}</p>
          </div>

          <Listen
            t={t}
            lang={lang}
            payload={{
              verdict: 'cabinet',
              banned: false,
              cabinet: {
                total: Math.min(99, s.total),
                failed: failed.slice(0, 3).map((x) => ({ product: itemName(x.it, t.unnamed).slice(0, 100), batch: x.it.batch.slice(0, 40) })),
                check: Math.min(99, s.check),
                expired: Math.min(99, s.expired),
                soon: Math.min(99, s.soon),
                shared: result.shared.slice(0, 2).map((x) => x.salt.slice(0, 60)),
                banned: Math.min(99, s.banned),
              },
            }}
          />

          {result.shared.map((sh) => (
            <div key={sh.salt} className="shared">
              <Mark tone="warn" size={30} />
              <div>
                <h2>{fill(t.sharedTitle, { salt: cap(sh.salt), n: num(sh.ids.length, lang) })}</h2>
                <p>{t.sharedSub}</p>
                <p className="shared-names">{sh.ids.map((x) => byId.get(x)).filter(Boolean).map((x) => itemName(x!, t.unnamed)).join(' · ')}</p>
              </div>
            </div>
          ))}

          <ul className="meds">
            {rows.map(({ it, r, pills, tone: rt }) => {
              const top = r.hits[0]
              const isOpen = open === it.id
              return (
                <li key={it.id} className={`med ${rt}`}>
                  <button className="med-row" onClick={() => setOpen(isOpen ? null : it.id)} aria-expanded={isOpen}>
                    <span className="med-mark">{rt === 'neutral' ? <span className="dot" /> : <Mark tone={rt} size={26} />}</span>
                    <span className="med-main">
                      <strong>{itemName(it, t.unnamed)}</strong>
                      <span className="med-meta">
                        {it.batch && <span className="stamp code">{it.batch}</span>}
                        {it.manufacturer && <span className="maker">{company(it.manufacturer)}</span>}
                      </span>
                      <span className="pills">
                        {pills.map((p) => <span key={p.text} className={`pill ${p.tone}`}>{p.text}</span>)}
                      </span>
                    </span>
                    <span className="chev" aria-hidden="true">{isOpen ? '−' : '+'}</span>
                  </button>
                  {isOpen && (
                    <div className="med-more">
                      {top && (
                        <dl>
                          <dt>{t.product}</dt><dd>{top.brand_name ? `${top.brand_name}, ` : ''}{top.product_name}</dd>
                          <dt>{t.batch}</dt><dd className="code">{top.batch_no}</dd>
                          <dt>{t.maker}</dt><dd>{top.manufacturer}</dd>
                          <dt>{t.kind}</dt><dd>{top.kind === 'spurious' ? t.spurious : t.nsq}</dd>
                          {top.reason && (<><dt>{t.reason}</dt><dd>{top.reason}</dd></>)}
                          <dt>{t.month}</dt><dd>{fmtMonth(top.report_month, lang)}</dd>
                        </dl>
                      )}
                      {r.banned.map((b) => <p key={b.notification + b.combination} className="ban">{t.banned} {b.combination} <span className="note">({b.notification})</span></p>)}
                      {it.salts.filter(Boolean).length > 0 && <p className="note">{t.salts}: {it.salts.filter(Boolean).join(', ')}</p>}
                      <div className="med-actions">
                        {top && <a className="more" href={SOURCE_NSQ} target="_blank" rel="noreferrer">{t.viewSource} ↗</a>}
                        <button className="text-btn" onClick={() => cabinet.remove(it.id)}>{t.removeItem}</button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}

      <div className="cab-actions">
        <button className="primary scan-big" onClick={onScan}><CameraIcon /> {t.scanMore}</button>
        <button className="pill-btn" onClick={onType}>{t.typeOne}</button>
      </div>

      <WatchPanel t={t} lang={lang} items={items} onChange={setWatching} />

      {result && (
        <p className="note center">
          {fill(t.checkedAgainst, {
            n: num(result.data.alerts, lang),
            from: fmtMonth(result.data.first_month, lang),
            to: fmtMonth(result.data.last_month, lang),
            c: result.data.banned_combinations,
          })}
        </p>
      )}
      <p className="center">
        <button
          className="text-btn"
          onClick={() => {
            if (window.confirm(t.clearConfirm)) cabinet.clear()
          }}
        >
          {t.clearAll}
        </button>
      </p>
    </section>
  )
}

const rank = (x: Tone | 'neutral') => ({ bad: 0, warn: 1, neutral: 2, good: 3 })[x]
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/* ---------- Alerts ---------- */

const WATCH_FLAG = 'dawa.watching.v1'

function WatchPanel({ t, lang, items, onChange }: { t: Dict; lang: Lang; items: CabItem[]; onChange: (on: boolean) => void }) {
  const [support] = useState<PushSupport>(() => pushSupport())
  const [sub, setSub] = useState<PushSubscription | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const on = Boolean(sub)
  const watchItems = items.filter((i) => i.batch.trim()).map((i) => ({ batch: i.batch, manufacturer: i.manufacturer || undefined, label: itemName(i, '').slice(0, 80) || undefined }))
  const sig = JSON.stringify(watchItems)

  useEffect(() => {
    if (support !== 'ok') return
    currentSubscription()
      .then((s) => {
        if (s && localStorage.getItem(WATCH_FLAG) === '1') setSub(s)
      })
      .catch(() => {})
  }, [support])

  useEffect(() => onChange(on), [on, onChange])

  // Keep the server's watch list in step with the cabinet.
  useEffect(() => {
    if (!sub) return
    const h = setTimeout(() => { api.watch({ subscription: sub.toJSON(), lang, items: watchItems }).catch(() => {}) }, 600)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, sig, lang])

  async function turnOn() {
    setBusy(true)
    setMsg(null)
    try {
      const { key } = await api.pushKey()
      if (!key) return setMsg(t.watchUnsupported)
      const s = await subscribe(key)
      if (!s) return setMsg(t.watchDenied)
      await api.watch({ subscription: s.toJSON(), lang, items: watchItems })
      localStorage.setItem(WATCH_FLAG, '1')
      setSub(s)
    } catch (e) {
      setMsg(e instanceof ApiError && e.message !== 'error' ? e.message : t.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  async function turnOff() {
    if (!sub) return
    setBusy(true)
    try {
      await api.unwatch(sub.endpoint).catch(() => {})
      await sub.unsubscribe().catch(() => {})
      localStorage.removeItem(WATCH_FLAG)
      setSub(null)
      setMsg(null)
    } finally {
      setBusy(false)
    }
  }

  async function test() {
    if (!sub) return
    setBusy(true)
    try {
      const r = await api.watchTest(sub.endpoint)
      setMsg(r.sent ? t.watchTestSent : t.errorGeneric)
    } catch (e) {
      setMsg(e instanceof ApiError && e.message !== 'error' ? e.message : t.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`watch ${on ? 'on' : ''}`} id="watch">
      <Bell on={on} />
      <div className="watch-body">
        <h2>{t.watchTitle}</h2>
        <p>{on ? fill(t.watchingNow, { n: num(watchItems.length, lang) }) : t.watchBody}</p>
        {support === 'ok' && !on && <button className="primary saffron" onClick={turnOn} disabled={busy || !watchItems.length}>{busy ? <span className="spin" /> : null}{t.watchOn}</button>}
        {support === 'ok' && on && (
          <div className="watch-actions">
            <button className="pill-btn" onClick={test} disabled={busy}>{t.watchTest}</button>
            <button className="text-btn" onClick={turnOff} disabled={busy}>{t.watchOff}</button>
          </div>
        )}
        {support === 'ios-install' && <p className="note">{t.watchIos}</p>}
        {support === 'unsupported' && <p className="note">{t.watchUnsupported}</p>}
        {msg && <p className="note strong" role="status">{msg}</p>}
        <p className="note">{t.watchPrivacy}</p>
      </div>
    </section>
  )
}

function Bell({ on }: { on: boolean }) {
  return (
    <svg className="bell" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">
      <circle cx="24" cy="24" r="24" fill="currentColor" opacity={on ? 1 : 0.14} />
      <path d="M24 13a7 7 0 0 0-7 7v5.5L14.5 30h19L31 25.5V20a7 7 0 0 0-7-7z M21 32.5a3 3 0 0 0 6 0" fill="none" stroke={on ? '#3c0612' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/* ---------- Home: the story of the alert ---------- */

export function WatchSection({ t, lang }: { t: Dict; lang: Lang }) {
  const body = fill(t.pushBody, { label: t.watchSample, batch: 'CSR25114', month: new Date(Date.UTC(2027, 0, 1)).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) })
  return (
    <section className="watchsec" id="alerts">
      <div className="wrap watchsec-in">
        <div className="watchsec-copy">
          <SectionHead kicker={t.watchKicker} title={t.watchSecTitle} />
          <p className="intro">{t.watchSecBody}</p>
          <p className="note">{t.watchSecNote}</p>
        </div>
        <div className="lock" aria-hidden="true">
          <div className="lock-screen">
            <p className="lock-time">9:41</p>
            <p className="lock-date">{new Date(Date.UTC(2027, 0, 14)).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</p>
            <div className="notif">
              <div className="notif-head">
                <img src="/icon-192.png" alt="" width="20" height="20" />
                <span>{t.title}</span>
                <span className="notif-when">{t.now}</span>
              </div>
              <strong>{t.pushTitle}</strong>
              <p>{body}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
