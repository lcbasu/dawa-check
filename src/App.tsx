import { useEffect, useRef, useState } from 'react'
import { api, ApiError, shrink, type CheckResult, type Hit, type Label, type Stats } from './api'
import { fill, T, type Dict, type Lang } from './i18n'
import './App.css'

type Step =
  | { name: 'home' }
  | { name: 'reading'; photo: string }
  | { name: 'confirm'; photo?: string; label?: Label }
  | { name: 'result'; form: Form; result: CheckResult }

interface Form {
  batch: string
  manufacturer: string
  product: string
  salts: string
}

const SOURCE_NSQ = 'https://cdsco.gov.in/opencms/opencms/en/Notifications/nsq-drugs/'
const SOURCE_FDC = 'https://cdsco.gov.in/opencms/opencms/en/Drugs/FDC/'

const locale = (lang: Lang) => (lang === 'hi' ? 'hi-IN' : 'en-IN')
const fmtMonth = (m: string | undefined, lang: Lang) => {
  if (!m) return ''
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(locale(lang), { month: 'short', year: 'numeric', timeZone: 'UTC' })
}
const fmtDay = (d: string, lang: Lang) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const company = (s: string) => s.split(/,|\(|;/)[0].trim()

const initialLang = (): Lang => {
  try {
    const saved = localStorage.getItem('lang')
    if (saved === 'hi' || saved === 'en') return saved
  } catch { /* storage unavailable */ }
  return navigator.language?.startsWith('hi') ? 'hi' : 'en'
}

export default function App() {
  const [lang, setLang] = useState<Lang>(initialLang)
  const t = T[lang] as Dict
  const [step, setStep] = useState<Step>({ name: 'home' })
  const [stats, setStats] = useState<Stats | null>(null)
  const [recent, setRecent] = useState<Hit[]>([])
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = `${t.title} · ${t.headline}`
    try { localStorage.setItem('lang', lang) } catch { /* ignore */ }
  }, [lang, t])

  useEffect(() => {
    api.stats().then(setStats).catch(() => {})
    api.recent().then(setRecent).catch(() => {})
  }, [])

  useEffect(() => { window.scrollTo({ top: 0 }) }, [step.name])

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
      setStep({ name: 'confirm', photo, label: await api.readLabel(await shrink(file)) })
    } catch (e) {
      fail(e)
      setStep({ name: 'confirm', photo })
    }
  }

  const home = () => { setError(null); setStep({ name: 'home' }) }
  const scan = () => fileRef.current?.click()

  return (
    <div className="page">
      <header className="bar">
        <button className="wordmark" onClick={home}>
          <Seal /> {t.title}
        </button>
        <div className="langs" role="group" aria-label="Language">
          <button aria-pressed={lang === 'en'} onClick={() => setLang('en')} lang="en">English</button>
          <button aria-pressed={lang === 'hi'} onClick={() => setLang('hi')} lang="hi">हिंदी</button>
        </div>
      </header>

      <main>
        {error && (
          <p className="notice" role="alert">
            {error}
            <button onClick={() => setError(null)} aria-label="Close">×</button>
          </p>
        )}

        {step.name === 'home' && (
          <section className="home">
            <h1>{t.headline}</h1>
            <p className="lede">{t.lede}</p>
            <button className="btn primary" onClick={scan}><CameraIcon /> {t.scan}</button>
            <button className="link" onClick={() => setStep({ name: 'confirm' })}>{t.type}</button>
            <Where t={t} />
            {stats && (
              <p className="quiet">
                {fill(t.statsLine, { n: stats.alerts.toLocaleString(locale(lang)), m: fmtMonth(stats.last_month, lang) })}
              </p>
            )}
          </section>
        )}

        {step.name === 'reading' && (
          <section className="reading" aria-live="polite">
            <div className="shot"><img src={step.photo} alt="" /><span className="sweep" /></div>
            <h2>{t.reading}</h2>
            <p className="quiet">{t.readingHint}</p>
          </section>
        )}

        {step.name === 'confirm' && (
          <Confirm
            t={t}
            photo={step.photo}
            label={step.label}
            onRetake={scan}
            onSubmit={async (form) => {
              setError(null)
              try {
                const result = await api.check({
                  batch: form.batch,
                  manufacturer: form.manufacturer || undefined,
                  product: form.product || undefined,
                  salts: form.salts.split(/\n|\+/).map((s) => s.trim()).filter(Boolean),
                })
                setStep({ name: 'result', form, result })
              } catch (e) {
                fail(e)
              }
            }}
          />
        )}

        {step.name === 'result' && <Result t={t} lang={lang} form={step.form} result={step.result} onAgain={home} />}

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

        {step.name === 'home' && (
          <>
            <section className="block">
              <h2>{t.howTitle}</h2>
              <ol className="steps">
                {t.how.map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            </section>
            {recent.length > 0 && (
              <section className="block">
                <h2>{t.recentTitle}</h2>
                <ul className="recent">
                  {recent.slice(0, 5).map((r) => (
                    <li key={r.id ?? r.batch_no}>
                      <span className="what">
                        {r.brand_name || r.product_name}
                        <small>{company(r.manufacturer)} · {fmtMonth(r.report_month, lang)}</small>
                      </span>
                      <span className="code">{r.batch_no}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="block small">
              <h2>{t.sourcesTitle}</h2>
              <p><a href={SOURCE_NSQ} target="_blank" rel="noreferrer">{t.sources1}</a></p>
              <p><a href={SOURCE_FDC} target="_blank" rel="noreferrer">{t.sources2}</a></p>
              <p>{t.privacy}</p>
            </section>
          </>
        )}
      </main>

      <footer className="foot">
        <p>{t.notAdvice}</p>
        <p>{t.footer} <a href="https://github.com/lcbasu/batch-check" target="_blank" rel="noreferrer">GitHub</a></p>
      </footer>
    </div>
  )
}

function Seal() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M7.5 12.4l3 3 6-6.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx="12" cy="13.2" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

/** A specimen of the printed block on the back of a strip, with the batch line marked. */
function Where({ t }: { t: Dict }) {
  return (
    <figure className="where">
      <div className="specimen" aria-hidden="true">
        <span>Mfd. by: Sample Pharma Ltd.</span>
        <span className="mark">B.No. KT24117B</span>
        <span>Mfg. 03/2026 &nbsp; Exp. 02/2028</span>
      </div>
      <figcaption>
        <strong>{t.whereTitle}</strong>
        {t.whereHint}
      </figcaption>
    </figure>
  )
}

function Confirm({ t, photo, label, onRetake, onSubmit }: { t: Dict; photo?: string; label?: Label; onRetake: () => void; onSubmit: (f: Form) => Promise<void> }) {
  const [form, setForm] = useState<Form>(() => ({
    batch: label?.batch_no ?? '',
    manufacturer: label?.manufacturer ?? '',
    product: [label?.brand_name, label?.product_name].filter(Boolean).join(' · '),
    salts: (label?.salts ?? []).map((s) => [s.name, s.strength].filter(Boolean).join(' ')).join('\n'),
  }))
  const [busy, setBusy] = useState(false)
  const unsure = new Set(label?.unreadable ?? [])
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value })

  return (
    <section className="confirm">
      {photo && (
        <div className="photo-row">
          <img src={photo} alt="" />
          <button className="link" onClick={onRetake}>{t.retake}</button>
        </div>
      )}
      <h1>{t.confirmTitle}</h1>
      <p className="lede">{t.confirmHint}</p>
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
          <input className="code-input" value={form.batch} onChange={set('batch')} placeholder={t.batchPh} autoCapitalize="characters" autoComplete="off" spellCheck={false} required maxLength={40} autoFocus={!label} />
        </label>
        <label className={unsure.has('manufacturer') ? 'unsure' : ''}>
          <span>{t.maker} <em>{t.optional}</em></span>
          <input value={form.manufacturer} onChange={set('manufacturer')} placeholder={t.makerPh} maxLength={200} />
        </label>
        <label className={unsure.has('salts') ? 'unsure' : ''}>
          <span>{t.salts} <em>{t.optional} · {t.saltsHint}</em></span>
          <textarea rows={3} value={form.salts} onChange={set('salts')} />
        </label>
        <button className="btn primary" disabled={busy || !form.batch.trim()}>{busy ? t.checking : t.check}</button>
      </form>
    </section>
  )
}

function Result({ t, lang, form, result, onAgain }: { t: Dict; lang: Lang; form: Form; result: CheckResult; onAgain: () => void }) {
  const v = result.batch.verdict
  const top = result.batch.hits[0]
  const bans = result.combination.banned
  const general = bans.filter((b) => !b.dosage_form)
  const formOnly = bans.filter((b) => b.dosage_form)
  const tone = v === 'flagged' ? 'bad' : v === 'clear' ? 'good' : 'warn'

  return (
    <section className="result" aria-live="polite">
      <div className={`verdict ${general.length > 0 ? 'bad' : tone}`}>
        <VerdictIcon tone={general.length > 0 ? 'bad' : tone} />
        <h1>{t[v]}</h1>
        <p>{t[`${v}Sub` as keyof Dict] as string}</p>
        {general.length > 0 && (
          <div className="also">
            <h1>{t.banned}</h1>
            <p>{t.bannedSub}</p>
          </div>
        )}
      </div>

      <Listen
        t={t}
        lang={lang}
        payload={{ verdict: v, banned: general.length > 0, product: top?.product_name ?? form.product, batch: form.batch, month: top?.report_month, reason: top?.reason ?? undefined }}
      />

      {top && (
        <section className="detail">
          <h2>{t.alertTitle}</h2>
          <dl>
            <dt>{t.product}</dt><dd>{top.brand_name ? `${top.brand_name}, ` : ''}{top.product_name}</dd>
            <dt>{t.batch}</dt><dd className="code">{top.batch_no}</dd>
            <dt>{t.maker}</dt><dd>{top.manufacturer}</dd>
            <dt>{t.kind}</dt><dd>{top.kind === 'spurious' ? t.spurious : t.nsq}</dd>
            {top.reason && (<><dt>{t.reason}</dt><dd>{top.reason}</dd></>)}
            {(top.mfg_date || top.expiry_date) && (<><dt>{t.dates}</dt><dd>{top.mfg_date ?? '—'} / {top.expiry_date ?? '—'}</dd></>)}
            {top.reported_by && (<><dt>{t.lab}</dt><dd>{top.reported_by}</dd></>)}
            <dt>{t.month}</dt><dd>{fmtMonth(top.report_month, lang)}</dd>
            {top.firm_reply && (<><dt>{t.firmReply}</dt><dd>{top.firm_reply}</dd></>)}
          </dl>
          {result.batch.hits.length > 1 && (
            <p className="quiet">+{result.batch.hits.length - 1} {lang === 'hi' ? 'और मिलान' : 'more matches'}: {result.batch.hits.slice(1, 4).map((h) => `${h.batch_no} (${company(h.manufacturer)})`).join(', ')}</p>
          )}
          <a className="out" href={SOURCE_NSQ} target="_blank" rel="noreferrer">{t.viewSource} ↗</a>
        </section>
      )}

      {general.length > 0 && (
        <section className="detail">
          <h2>{t.notification}</h2>
          {general.map((b) => (
            <p key={b.notification + b.combination}>{b.combination}<br /><span className="quiet">{b.notification}, {fmtDay(b.notified_on, lang)}</span></p>
          ))}
          <a className="out" href={SOURCE_FDC} target="_blank" rel="noreferrer">{t.viewSource} ↗</a>
        </section>
      )}

      {general.length === 0 && formOnly.length > 0 && (
        <section className="detail">
          <h2>{t.formBanned}</h2>
          {formOnly.map((b) => (
            <p key={b.notification + b.dosage_form}>{t.onlyAs} {b.dosage_form}<br /><span className="quiet">{b.combination}, {b.notification}</span></p>
          ))}
        </section>
      )}

      {bans.length === 0 && result.combination.checked && <p className="quiet ok-line">✓ {t.comboOk}</p>}

      <button className="btn secondary" onClick={onAgain}>{t.again}</button>
      <p className="quiet center">
        {fill(t.checkedAgainst, {
          n: result.data.alerts.toLocaleString(locale(lang)),
          from: fmtMonth(result.data.first_month, lang),
          to: fmtMonth(result.data.last_month, lang),
          c: result.data.banned_combinations,
        })}
      </p>
    </section>
  )
}

function VerdictIcon({ tone }: { tone: 'bad' | 'warn' | 'good' }) {
  return (
    <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
      <circle cx="20" cy="20" r="19" fill="currentColor" />
      {tone === 'good' ? (
        <path d="M12 20.5l5.5 5.5L28.5 14" stroke="#fff" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <>
          <path d="M20 10.5v12" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
          <circle cx="20" cy="28.5" r="2.1" fill="#fff" />
        </>
      )}
    </svg>
  )
}

function Listen({ t, lang, payload }: { t: Dict; lang: Lang; payload: Record<string, unknown> }) {
  const [playing, setPlaying] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => audio.current?.pause(), [])

  async function play(code: string) {
    audio.current?.pause()
    if (playing === code) return setPlaying(null)
    setPlaying(code)
    setLoading(true)
    setMsg(null)
    try {
      const a = new Audio(URL.createObjectURL(await api.speak({ ...payload, lang: code })))
      audio.current = a
      a.onended = () => setPlaying(null)
      await a.play()
    } catch (e) {
      setPlaying(null)
      setMsg(e instanceof ApiError && e.message !== 'error' ? e.message : t.errorGeneric)
    } finally {
      setLoading(false)
    }
  }
  const mine = lang === 'hi' ? 'hi-IN' : 'en-IN'
  return (
    <div className="listen">
      <button className="btn primary" onClick={() => play(mine)} aria-pressed={playing === mine}>
        {playing === mine ? (loading ? <span className="dots" aria-label="Loading" /> : <StopIcon />) : <SpeakerIcon />}
        {playing === mine && !loading ? t.stop : t.listen}
      </button>
      <button className="link" onClick={() => play(t.otherCode)} lang={t.otherCode.slice(0, 2)}>
        {playing === t.otherCode ? t.stop : t.listenOther}
      </button>
      {msg && <p className="quiet">{msg}</p>}
    </div>
  )
}

function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
      <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" />
    </svg>
  )
}
