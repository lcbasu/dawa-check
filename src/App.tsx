import { useEffect, useRef, useState } from 'react'
import { api, ApiError, shrink, type CheckResult, type Hit, type Label, type Stats } from './api'
import { T, type Dict, type Lang } from './i18n'
import './App.css'

type Step =
  | { name: 'home' }
  | { name: 'reading'; photo: string }
  | { name: 'confirm'; photo?: string; label?: Label }
  | { name: 'result'; photo?: string; form: Form; result: CheckResult }

interface Form {
  batch: string
  manufacturer: string
  product: string
  salts: string
}

const emptyForm: Form = { batch: '', manufacturer: '', product: '', salts: '' }

const fmtMonth = (m: string | undefined, lang: Lang) => {
  if (!m) return ''
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

const initialLang = (): Lang => {
  try {
    const saved = localStorage.getItem('lang')
    if (saved === 'hi' || saved === 'en') return saved
  } catch { /* storage unavailable */ }
  return navigator.language?.startsWith('hi') ? 'hi' : 'en'
}

export default function App() {
  const [lang, setLang] = useState<Lang>(initialLang)
  const t: Dict = T[lang]
  const [step, setStep] = useState<Step>({ name: 'home' })
  const [stats, setStats] = useState<Stats | null>(null)
  const [recent, setRecent] = useState<Hit[]>([])
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en'
    document.title = `${t.title}: ${t.tagline}`
    try { localStorage.setItem('lang', lang) } catch { /* ignore */ }
  }, [lang, t])

  useEffect(() => {
    api.stats().then(setStats).catch(() => {})
    api.recent().then(setRecent).catch(() => {})
  }, [])

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }) }, [step.name])

  const fail = (e: unknown) => {
    if (e instanceof ApiError) setError(e.status === 0 ? t.offline : e.message === 'error' ? t.errorGeneric : e.message)
    else setError(t.errorGeneric)
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return
    setError(null)
    const photo = URL.createObjectURL(file)
    setStep({ name: 'reading', photo })
    try {
      const label = await api.readLabel(await shrink(file))
      setStep({ name: 'confirm', photo, label })
    } catch (e) {
      fail(e)
      setStep({ name: 'confirm', photo })
    }
  }

  return (
    <div className="page">
      <header className="top">
        <button className="brand" onClick={() => setStep({ name: 'home' })} aria-label={t.title}>
          <Mark /> <span>{t.title}</span>
        </button>
        <button className="lang" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} lang={lang === 'en' ? 'hi' : 'en'}>
          {t.langSwitch}
        </button>
      </header>

      <main>
        {error && (
          <div className="toast" role="alert">
            {error}
            <button onClick={() => setError(null)} aria-label="Dismiss">×</button>
          </div>
        )}

        {step.name === 'home' && (
          <Home t={t} lang={lang} stats={stats} onScan={() => fileRef.current?.click()} onType={() => setStep({ name: 'confirm' })} />
        )}

        {step.name === 'reading' && (
          <section className="card reading" aria-live="polite">
            <div className="photo scanning"><img src={step.photo} alt="" /></div>
            <h2>{t.reading}</h2>
            <p className="muted">{t.readingHint}</p>
          </section>
        )}

        {step.name === 'confirm' && (
          <Confirm
            t={t}
            photo={step.photo}
            label={step.label}
            onRescan={() => fileRef.current?.click()}
            onSubmit={async (form) => {
              setError(null)
              try {
                const result = await api.check({
                  batch: form.batch,
                  manufacturer: form.manufacturer || undefined,
                  product: form.product || undefined,
                  salts: form.salts.split(/\n|\+/).map((s) => s.trim()).filter(Boolean),
                })
                setStep({ name: 'result', photo: step.photo, form, result })
              } catch (e) {
                fail(e)
              }
            }}
          />
        )}

        {step.name === 'result' && (
          <Result t={t} lang={lang} form={step.form} result={step.result} onAgain={() => setStep({ name: 'home' })} />
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            onPhoto(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        {(step.name === 'home' || step.name === 'result') && (
          <>
            <How t={t} />
            {recent.length > 0 && <Recent t={t} lang={lang} rows={recent} />}
            <section className="sources">
              <h2>{t.sourcesTitle}</h2>
              <ul>
                <li>
                  <a href="https://cdsco.gov.in/opencms/opencms/en/Notifications/nsq-drugs/" target="_blank" rel="noreferrer">{t.sources1}</a>
                </li>
                <li>
                  <a href="https://cdsco.gov.in/opencms/opencms/en/Drugs/FDC/" target="_blank" rel="noreferrer">{t.sources2}</a>
                </li>
                <li>{t.privacy}</li>
              </ul>
            </section>
          </>
        )}
      </main>

      <footer className="foot">
        <p>{t.notAdvice}</p>
        <p>
          {t.footer} · <a href="https://github.com/lcbasu/batch-check" target="_blank" rel="noreferrer">GitHub</a>
        </p>
      </footer>
    </div>
  )
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
      <rect x="2" y="7" width="28" height="18" rx="5" fill="var(--ink)" />
      <circle cx="11" cy="16" r="4.5" fill="var(--foil)" />
      <circle cx="21" cy="16" r="4.5" fill="var(--foil)" />
      <path d="M18.6 16.2l1.7 1.7 3.2-3.6" stroke="var(--ink)" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Home({ t, lang, stats, onScan, onType }: { t: Dict; lang: Lang; stats: Stats | null; onScan: () => void; onType: () => void }) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1>{t.tagline}</h1>
        <p className="lede">{t.lede}</p>
        <div className="actions">
          <button className="primary big" onClick={onScan}>
            <CameraIcon /> {t.scan}
          </button>
          <button className="secondary big" onClick={onType}>{t.type}</button>
        </div>
        <p className="muted small">{t.scanHint}</p>
      </div>
      <Strip />
      <dl className="stats" aria-live="polite">
        <div>
          <dt>{t.statsAlerts}</dt>
          <dd>{stats ? stats.alerts.toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN') : '—'}</dd>
        </div>
        <div>
          <dt>{t.statsSince}</dt>
          <dd>{stats ? fmtMonth(stats.first_month, lang) : '—'}</dd>
        </div>
        <div>
          <dt>{t.statsUpdated}</dt>
          <dd>{stats ? fmtMonth(stats.last_month, lang) : '—'}</dd>
        </div>
      </dl>
    </section>
  )
}

/** The hero picture: a blister strip, its batch line under a scanning beam. */
function Strip() {
  return (
    <figure className="strip" aria-hidden="true">
      <svg viewBox="0 0 360 230">
        <defs>
          <linearGradient id="foil" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f4f5f7" />
            <stop offset=".45" stopColor="#c9ced6" />
            <stop offset=".55" stopColor="#eef0f3" />
            <stop offset="1" stopColor="#b8bec8" />
          </linearGradient>
          <radialGradient id="pill" cx=".35" cy=".3" r=".8">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#d3d8e0" />
          </radialGradient>
        </defs>
        <rect x="18" y="20" width="324" height="190" rx="18" fill="url(#foil)" stroke="#9aa2ae" />
        {[0, 1, 2, 3, 4].map((c) =>
          [0, 1].map((r) => (
            <g key={`${c}${r}`}>
              <ellipse cx={62 + c * 59} cy={66 + r * 62} rx="22" ry="22" fill="#00000014" transform="translate(2 4)" />
              <ellipse cx={62 + c * 59} cy={66 + r * 62} rx="22" ry="22" fill="url(#pill)" stroke="#a7aeb9" />
            </g>
          )),
        )}
        <text x="34" y="182" className="strip-text">B.No. SAMPLE-01</text>
        <text x="34" y="199" className="strip-text small">Mfd. by Sample Pharma · Exp. 12/2027</text>
        <rect className="beam" x="18" y="168" width="324" height="38" rx="6" />
      </svg>
    </figure>
  )
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}

function Confirm({ t, photo, label, onRescan, onSubmit }: { t: Dict; photo?: string; label?: Label; onRescan: () => void; onSubmit: (f: Form) => Promise<void> }) {
  const [form, setForm] = useState<Form>(() =>
    label
      ? {
          batch: label.batch_no ?? '',
          manufacturer: label.manufacturer ?? '',
          product: [label.brand_name, label.product_name].filter(Boolean).join(' · '),
          salts: label.salts.map((s) => [s.name, s.strength].filter(Boolean).join(' ')).join('\n'),
        }
      : emptyForm,
  )
  const [busy, setBusy] = useState(false)
  const unsure = new Set(label?.unreadable ?? [])
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value })

  return (
    <section className="card confirm">
      <div className="confirm-head">
        {photo && (
          <button className="thumb" onClick={onRescan} title={t.scan}>
            <img src={photo} alt="" />
          </button>
        )}
        <div>
          <h2>{t.confirmTitle}</h2>
          <p className="muted">{t.confirmHint}</p>
        </div>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!form.batch.trim()) return
          setBusy(true)
          await onSubmit(form)
          setBusy(false)
        }}
      >
        <label className={unsure.has('batch_no') ? 'unsure' : ''}>
          <span>{t.batch}</span>
          <input className="mono" value={form.batch} onChange={set('batch')} placeholder={t.batchPh} autoCapitalize="characters" autoComplete="off" spellCheck={false} required maxLength={40} autoFocus={!label} />
        </label>
        <label className={unsure.has('manufacturer') ? 'unsure' : ''}>
          <span>{t.maker}</span>
          <input value={form.manufacturer} onChange={set('manufacturer')} placeholder={t.makerPh} maxLength={200} />
        </label>
        <label>
          <span>{t.product}</span>
          <input value={form.product} onChange={set('product')} maxLength={200} />
        </label>
        <label className={unsure.has('salts') ? 'unsure' : ''}>
          <span>{t.salts} <em>{t.saltsHint}</em></span>
          <textarea rows={3} value={form.salts} onChange={set('salts')} />
        </label>
        <button className="primary big" disabled={busy || !form.batch.trim()}>{busy ? t.checking : t.check}</button>
      </form>
    </section>
  )
}

function Result({ t, lang, form, result, onAgain }: { t: Dict; lang: Lang; form: Form; result: CheckResult; onAgain: () => void }) {
  const v = result.batch.verdict
  const top = result.batch.hits[0]
  const bans = result.combination.banned
  const banned = bans.some((b) => !b.dosage_form)
  const formBans = bans.filter((b) => b.dosage_form)
  const tone = v === 'flagged' || banned ? 'danger' : v === 'clear' ? 'ok' : 'warn'
  return (
    <section className={`card result ${tone}`} aria-live="polite">
      <div className="verdict">
        <VerdictIcon tone={tone} />
        <div>
          <h2>{t[v]}</h2>
          <p>{t[`${v}Sub` as keyof Dict]}</p>
        </div>
      </div>
      <Listen
        t={t}
        lang={lang}
        payload={{ verdict: v, banned, product: top?.product_name ?? form.product, batch: form.batch, month: top?.report_month, reason: top?.reason ?? undefined }}
      />

      {result.batch.hits.length > 0 && (
        <div className="hits">
          {result.batch.hits.slice(0, 3).map((h) => (
            <article key={h.id} className="hit">
              <header>
                <span className={`tag ${h.kind}`}>{h.kind === 'spurious' ? t.spurious : t.nsq}</span>
                <span className="muted">{t.alertFrom} · {fmtMonth(h.report_month, lang)}</span>
              </header>
              <h3>{h.brand_name ? `${h.brand_name} · ` : ''}{h.product_name}</h3>
              <dl>
                <dt>{t.batch}</dt><dd className="mono">{h.batch_no}</dd>
                <dt>{t.maker}</dt><dd>{h.manufacturer}</dd>
                {(h.mfg_date || h.expiry_date) && (<><dt>{t.mfg} / {t.exp}</dt><dd>{h.mfg_date ?? '—'} / {h.expiry_date ?? '—'}</dd></>)}
                {h.reason && (<><dt>{t.reason}</dt><dd>{h.reason}</dd></>)}
                {h.firm_reply && (<><dt>{t.firmReply}</dt><dd>{h.firm_reply}</dd></>)}
                {h.reported_by && (<><dt>{t.lab}</dt><dd>{h.reported_by}</dd></>)}
              </dl>
            </article>
          ))}
          <a className="source" href="https://cdsco.gov.in/opencms/opencms/en/Notifications/nsq-drugs/" target="_blank" rel="noreferrer">{t.viewSource} ↗</a>
        </div>
      )}

      <div className={`combo ${banned ? 'danger' : ''}`}>
        {banned ? (
          <>
            <h3>{t.banned}</h3>
            <p>{t.bannedSub}</p>
            {bans.filter((b) => !b.dosage_form).map((b) => (
              <p key={b.notification} className="muted small">
                {b.combination} · {b.notification} · {b.notified_on}
              </p>
            ))}
          </>
        ) : formBans.length > 0 ? (
          <>
            <h3>{t.formBanned}</h3>
            {formBans.map((b) => (
              <p key={b.notification + b.dosage_form} className="muted small">
                {t.onlyAs} <strong>{b.dosage_form}</strong>: {b.combination} · {b.notification} · {b.notified_on}
              </p>
            ))}
          </>
        ) : (
          <p className="muted">{result.combination.checked ? `✓ ${t.comboOk}` : t.comboNA}</p>
        )}
      </div>

      <p className="muted small">
        {t.checkedAgainst}: {result.data.alerts.toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN')} {t.alertsWord} ({fmtMonth(result.data.first_month, lang)}–{fmtMonth(result.data.last_month, lang)}) {t.and} {result.data.banned_combinations} {t.combosWord}.
      </p>
      <button className="secondary big" onClick={onAgain}>{t.again}</button>
    </section>
  )
}

function VerdictIcon({ tone }: { tone: 'danger' | 'warn' | 'ok' }) {
  return (
    <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" className="vicon">
      <circle cx="24" cy="24" r="22" fill="currentColor" />
      {tone === 'ok' ? (
        <path d="M14 25l7 7 13-15" stroke="#fff" strokeWidth="4.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <>
          <rect x="21.5" y="11" width="5" height="18" rx="2.5" fill="#fff" />
          <circle cx="24" cy="35.5" r="3" fill="#fff" />
        </>
      )}
    </svg>
  )
}

function Listen({ t, lang, payload }: { t: Dict; lang: Lang; payload: Record<string, unknown> }) {
  const [playing, setPlaying] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => audio.current?.pause(), [])

  async function play(code: 'hi-IN' | 'en-IN') {
    audio.current?.pause()
    if (playing === code) return setPlaying(null)
    setPlaying(code)
    setMsg(null)
    try {
      const blob = await api.speak({ ...payload, lang: code })
      const a = new Audio(URL.createObjectURL(blob))
      audio.current = a
      a.onended = () => setPlaying(null)
      await a.play()
    } catch (e) {
      setPlaying(null)
      setMsg(e instanceof ApiError && e.message !== 'error' ? e.message : t.errorGeneric)
    }
  }
  const order: ('hi-IN' | 'en-IN')[] = lang === 'hi' ? ['hi-IN', 'en-IN'] : ['en-IN', 'hi-IN']
  return (
    <div className="listen">
      {order.map((code) => (
        <button key={code} className={code === order[0] ? 'primary' : 'secondary'} onClick={() => play(code)} lang={code}>
          {playing === code ? `■ ${t.stop}` : `▶ ${code === 'hi-IN' ? t.listenHi : t.listenEn}`}
        </button>
      ))}
      {msg && <p className="muted small">{msg}</p>}
    </div>
  )
}

function How({ t }: { t: Dict }) {
  const steps = [
    [t.how1, t.how1d],
    [t.how2, t.how2d],
    [t.how3, t.how3d],
    [t.how4, t.how4d],
  ]
  return (
    <section className="how">
      <h2>{t.howTitle}</h2>
      <ol>
        {steps.map(([h, d], i) => (
          <li key={i}>
            <span className="n">{i + 1}</span>
            <h3>{h}</h3>
            <p>{d}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Recent({ t, lang, rows }: { t: Dict; lang: Lang; rows: Hit[] }) {
  return (
    <section className="recent">
      <h2>{t.recentTitle}</h2>
      <ul>
        {rows.map((r, i) => (
          <li key={i}>
            <div>
              <strong>{r.brand_name ? `${r.brand_name} · ` : ''}{r.product_name}</strong>
              <span className="muted small">{r.manufacturer.split(',')[0]}</span>
            </div>
            <div className="right">
              <span className="mono">{r.batch_no}</span>
              <span className={`tag ${r.kind}`}>{fmtMonth(r.report_month, lang)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
