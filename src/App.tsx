import { useEffect, useRef, useState } from 'react'
import { api, ApiError, shrink, type CheckResult, type Hit, type Stats } from './api'
import { cabinet, fromLabel, newId, useCabinet, type CabItem } from './store'
import { CabinetView, Review, WatchSection } from './Cabinet'
import { fill, T, type Dict, type Lang } from './i18n'
import { CameraIcon, Flourish, Sun, Listen, Mark, SectionHead, Wave, company, fmtDay, fmtMonth, fmtMonthLong, num, type Tone } from './ui'
import './App.css'

type Step =
  | { name: 'home' }
  | { name: 'reading'; photo: string }
  | { name: 'review'; photo?: string; items: CabItem[] }
  | { name: 'cabinet' }
  | { name: 'result'; form: Form; result: CheckResult }

interface Form {
  batch: string
  manufacturer: string
  salts: string
}

const SOURCE_NSQ = 'https://cdsco.gov.in/opencms/opencms/en/Notifications/nsq-drugs/'
const SOURCE_FDC = 'https://cdsco.gov.in/opencms/opencms/en/Drugs/FDC/'
const HERO_PHOTO = 'https://images.unsplash.com/photo-1762328494465-274a63177884?w=1400&q=80&auto=format&fit=crop'
// Real batches from CDSCO's lists, chosen to cover everyday medicines and fakes,
// then two made-up codes that show the other two answers.
const EXAMPLES: { b: string; name: string; fake?: boolean }[] = [
  { b: 'PCTJ26008', name: 'Paracetamol' },
  { b: '2508000965', name: 'Azithromycin' },
  { b: '26RT0069C', name: 'Levocetirizine' },
  { b: 'HT25293', name: 'Pantoprazole' },
  { b: 'AT2601081A', name: 'Nitroglycerin' },
  { b: 'TC2439', name: 'Cefixime', fake: true },
  { b: 'BDS25003', name: 'Probiotic', fake: true },
]
const OTHER_ANSWERS: { b: string; note: 'exLook' | 'exClear' }[] = [
  { b: 'PCTJ2600B', note: 'exLook' },
  { b: 'KT24117B', note: 'exClear' },
]


/** The test a batch failed, in two or three words, from CDSCO's long sentence. */
function failedOn(reason: string | null): string {
  if (!reason) return '—'
  const r = reason.toLowerCase()
  const tests: [RegExp, string][] = [
    [/spurious|not manufactured|counterfeit/, 'Spurious'],
    [/identification/, 'Wrong drug'],
    [/assay|content/, 'Strength'],
    [/dissolution/, 'Dissolution'],
    [/disintegration/, 'Disintegration'],
    [/steril/, 'Sterility'],
    [/particulate/, 'Particles'],
    [/description/, 'Appearance'],
    [/uniformity/, 'Uniformity'],
    [/ph\b/, 'pH'],
  ]
  return tests.find(([re]) => re.test(r))?.[1] ?? 'Other test'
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
  const t = T[lang] as Dict
  const [step, setStep] = useState<Step>(() => (location.hash === '#cabinet' ? { name: 'cabinet' } : { name: 'home' }))
  const saved = useCabinet()
  const [stats, setStats] = useState<Stats | null>(null)
  const [recent, setRecent] = useState<Hit[]>([])
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = `${t.title} · ${t.tagline}`
    try { localStorage.setItem('lang', lang) } catch { /* ignore */ }
  }, [lang, t])

  useEffect(() => {
    api.stats().then(setStats).catch(() => {})
    api.recent().then(setRecent).catch(() => {})
  }, [])

  useEffect(() => { window.scrollTo({ top: 0 }) }, [step.name])

  // The cabinet has its own address, so a notification can open it directly.
  useEffect(() => {
    const want = step.name === 'cabinet' ? '#cabinet' : ''
    if (location.hash !== want && !(want === '' && location.hash !== '#cabinet')) history.replaceState(null, '', want || location.pathname)
  }, [step.name])
  useEffect(() => {
    const onHash = () => { if (location.hash === '#cabinet') setStep({ name: 'cabinet' }) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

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
      const { items } = await api.readLabels(await shrink(file))
      setStep({ name: 'review', photo, items: items.map(fromLabel) })
    } catch (e) {
      fail(e)
      setStep({ name: 'review', photo, items: [] })
    }
  }

  async function check(form: Form) {
    setError(null)
    try {
      const result = await api.check({
        batch: form.batch.trim(),
        manufacturer: form.manufacturer.trim() || undefined,
        salts: form.salts.split(/\n|\+/).map((s) => s.trim()).filter(Boolean),
      })
      setStep({ name: 'result', form, result })
    } catch (e) {
      fail(e)
    }
  }

  const home = () => { setError(null); setStep({ name: 'home' }) }
  const openCabinet = () => { setError(null); setStep({ name: 'cabinet' }) }
  const typeOne = () => {
    setStep({ name: 'home' })
    setTimeout(() => document.getElementById('batch')?.focus(), 60)
  }
  const scan = () => fileRef.current?.click()
  const onHome = step.name === 'home'

  return (
    <div className={`site ${onHome ? 'is-home' : 'is-app'}`}>
      <header className="nav">
        <div className="nav-in">
          <button className="brand" onClick={home} aria-label={t.title}>
            <Sun size={24} /> <span>{t.title}</span>
          </button>
          {onHome && (
            <nav className="links" aria-label="Sections">
              <a href="#list">{t.navList}</a>
              <a href="#how">{t.navHow}</a>
              <a href="#sources">{t.navSources}</a>
            </nav>
          )}
          {saved.length > 0 && step.name !== 'cabinet' && (
            <button className="nav-cab" onClick={openCabinet}>
              {t.navCabinet} <span className="count">{saved.length}</span>
            </button>
          )}
          <div className="langs" role="group" aria-label="Language">
            <button aria-pressed={lang === 'en'} onClick={() => setLang('en')} lang="en">EN</button>
            <button aria-pressed={lang === 'hi'} onClick={() => setLang('hi')} lang="hi">हिं</button>
          </div>
        </div>
      </header>

      {error && (
        <p className="notice" role="alert">
          {error}
          <button onClick={() => setError(null)} aria-label="Close">×</button>
        </p>
      )}

      {onHome && (
        <main>
          <Hero t={t} lang={lang} onCheck={(batch) => check({ batch, manufacturer: '', salts: '' })} onScan={scan} />
          {stats && stats.by_year.length > 1 && <Ticker t={t} lang={lang} stats={stats} />}
          {stats && stats.by_year.length > 1 && <Proof t={t} lang={lang} stats={stats} />}
          {recent.length > 0 && <List t={t} lang={lang} rows={recent} />}
          <Verdicts t={t} />
          <WatchSection t={t} lang={lang} />
          <How t={t} />
          <Credits t={t} />
        </main>
      )}

      {step.name === 'reading' && (
        <main className="flow reading" aria-live="polite">
          <div className="shot"><img src={step.photo} alt="" /><span className="sweep" /></div>
          <h1>{t.reading}</h1>
          <p className="sub">{t.readingHint}</p>
        </main>
      )}

      {step.name === 'review' && (
        <main className="flow">
          <Review
            key={step.photo}
            t={t}
            photo={step.photo}
            initial={step.items}
            onRetake={scan}
            onSave={(items) => { cabinet.add(items); openCabinet() }}
          />
        </main>
      )}

      {step.name === 'cabinet' && (
        <main className="flow wide">
          <CabinetView t={t} lang={lang} onScan={scan} onType={typeOne} />
        </main>
      )}

      {step.name === 'result' && (
        <main className="flow">
          <Result t={t} lang={lang} form={step.form} result={step.result} onAgain={home} onOpenCabinet={openCabinet} />
        </main>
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

      <footer className="foot">
        <div className="wrap foot-in">
          <Flourish />
          <p className="foot-brand"><span lang="hi">पहले जाँचो, फिर खाओ।</span> <em lang="en">{t.tagline}</em></p>
          <p>{t.notAdvice}</p>
          <p>{t.footer}</p>
        </div>
      </footer>
    </div>
  )
}


function Hero({ t, lang, onCheck, onScan }: { t: Dict; lang: Lang; onCheck: (batch: string) => Promise<void>; onScan: () => void }) {
  const [batch, setBatch] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (b: string) => {
    if (!b.trim()) return
    setBusy(true)
    await onCheck(b)
    setBusy(false)
  }
  return (
    <section className="hero">
      <div className="wrap hero-in">
        <div className="hero-copy">
          <p className="kicker">{t.kicker}</p>
          <h1 lang="hi">पहले <em>जाँचो</em>,<br />फिर खाओ।</h1>
          <p className="tagline" lang="en">{t.tagline}</p>
          <p className="lede">{t.lede}</p>
          <button className="scan-cta" onClick={onScan}>
            <span className="scan-ico"><CameraIcon /></span>
            <span><b>{t.scanCta}</b><small>{t.scanCtaSub}</small></span>
          </button>
          <p className="or">{t.orType}</p>
          <form
            className="box"
            onSubmit={(e) => {
              e.preventDefault()
              go(batch)
            }}
          >
            <label className="sr" htmlFor="batch">{t.boxLabel}</label>
            <input
              id="batch"
              value={batch}
              onChange={(e) => setBatch(e.target.value.toUpperCase())}
              placeholder={t.boxPh}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
            />
            <button type="submit" className="go" disabled={busy || !batch.trim()}>{busy ? t.checking : t.check}</button>
          </form>
          <div className="try">
            <p>{t.tryReal}</p>
            <div className="ex">
              {EXAMPLES.map((e) => (
                <button key={e.b} onClick={() => { setBatch(e.b); go(e.b) }}>
                  <b>{e.b}</b>
                  <small><i lang="en">{e.name}</i>{e.fake && <> · <span>{t.exFake}</span></>}</small>
                </button>
              ))}
            </div>
            <p>{t.tryOther}</p>
            <div className="ex">
              {OTHER_ANSWERS.map((e) => (
                <button key={e.b} onClick={() => { setBatch(e.b); go(e.b) }}>
                  <b>{e.b}</b>
                  <small>{t[e.note]}</small>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="hero-art" aria-hidden="true">
          <i className="sun" />
          <div className="phone">
            <div className="screen">
              <i className="notch" />
              <img className="cam" src={HERO_PHOTO} alt="" loading="eager" fetchPriority="high" />
              <div className="frame"><i className="beam" /></div>
              <div className="sheet">
                <strong>{fill(t.heroSheetTitle, { n: 3 })}</strong>
                <ul className="sheet-rows">
                  <li><Mark tone="good" size={22} /><span><b lang="en">Paracetamol 500</b><small>{t.stOk}</small></span></li>
                  <li><Mark tone="bad" size={22} /><span><b lang="en">Cough syrup</b><small>{fill(t.stExpired, { m: fmtMonth('2026-10', lang) })}</small></span></li>
                  <li><Mark tone="warn" size={22} /><span><b lang="en">Cold &amp; flu tablet</b><small>{fill(t.stShared, { other: 'Paracetamol 500' })}</small></span></li>
                </ul>
                <span className="chips"><span className="say"><Wave /> {t.heroListen}</span><span>{t.heroDetails}</span></span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}



/** A slow ticker of the real yearly counts, like the credits under a film poster. */
function Ticker({ t, lang, stats }: { t: Dict; lang: Lang; stats: Stats }) {
  const items = (
    <>
      {stats.by_year.map((y) => (
        <span key={y.year}><b>{y.year}</b> {num(y.n, lang)}</span>
      ))}
      <span className="src">{t.tickerSource}</span>
    </>
  )
  return (
    <div className="ticker" aria-label={t.tickerSource}>
      <div aria-hidden="true">{items}{items}</div>
    </div>
  )
}



function Proof({ t, lang, stats }: { t: Dict; lang: Lang; stats: Stats }) {
  const years = stats.by_year
  const last = years[years.length - 1]
  const first = years[0]
  const max = Math.max(...years.map((y) => y.n))
  const times = Math.floor(last.n / first.n)
  return (
    <section className="proof">
      <div className="wrap">
        <SectionHead kicker={t.proofKicker} title={t.proofTitle} />
        <div className="proof-in">
          <div className="proof-copy">
            <p className="big">{num(last.n, lang)}</p>
            <p className="proof-line">{fill(t.proofLine, { y: last.year, y0: first.year, n0: num(first.n, lang) })}</p>
            {times >= 2 && <p className="times">{fill(t.proofTimes, { x: times, y0: first.year })}</p>}
            <p className="proof-note">{t.proofNote}</p>
            <p className="src">{fill(t.proofSource, { from: fmtMonth(stats.first_month, lang), to: fmtMonth(stats.last_month, lang) })}</p>
          </div>
          <figure className="chart">
            <ol className="bars" aria-label={t.proofKicker}>
              {years.map((y) => (
                <li key={y.year} className={y === last ? 'now' : ''}>
                  <span className="n">{num(y.n, lang)}</span>
                  <span className="bar" style={{ height: `${Math.max(3, (y.n / max) * 100)}%` }} />
                  <span className="y">{y.year}</span>
                </li>
              ))}
            </ol>
          </figure>
        </div>
      </div>
    </section>
  )
}

function List({ t, lang, rows }: { t: Dict; lang: Lang; rows: Hit[] }) {
  const month = rows[0]?.report_month ? fmtMonthLong(rows[0].report_month, lang) : ''
  return (
    <section className="list" id="list">
      <div className="wrap">
        <SectionHead kicker={fill(t.listKicker, { m: month })} title={t.listTitle} />
        <p className="intro">{t.listLede}</p>
        <div className="register">
          <div className="reg-in" role="table">
            <div className="row head" role="row">
              <span role="columnheader" className="no">No.</span>
              <span role="columnheader">{t.colMedicine}</span>
              <span role="columnheader">{t.colMaker}</span>
              <span role="columnheader">{t.colBatch}</span>
              <span role="columnheader">{t.colWhy}</span>
            </div>
            {rows.slice(0, 7).map((r, i) => (
              <div className="row" role="row" key={`${r.batch_no}-${r.product_name}`}>
                <span role="cell" className="no">{i + 1}</span>
                <span role="cell" className="med">
                  <strong>{r.brand_name || r.product_name.split(/ tablets| capsules| injection| syrup| gel| suspension/i)[0]}</strong>
                  <small>{r.brand_name ? r.product_name : fmtMonth(r.report_month, lang)}</small>
                </span>
                <span role="cell" className="maker">{company(r.manufacturer)}</span>
                <span role="cell"><span className="stamp code">{r.batch_no}</span></span>
                <span role="cell" className="why"><i className={r.kind === 'spurious' ? 'dot bad' : 'dot warn'} />{failedOn(r.reason)}</span>
              </div>
            ))}
          </div>
        </div>
        <a className="more" href={SOURCE_NSQ} target="_blank" rel="noreferrer">{t.viewSource} ↗</a>
      </div>
    </section>
  )
}

function Verdicts({ t }: { t: Dict }) {
  const items: [Tone, string, string, string][] = [
    ['bad', t.v1, t.v1alt, t.v1d],
    ['warn', t.v2, t.v2alt, t.v2d],
    ['warn', t.v3, t.v3alt, t.v3d],
    ['bad', t.v4, t.v4alt, t.v4d],
  ]
  return (
    <section className="verdicts">
      <div className="wrap">
        <SectionHead kicker={t.verdictsKicker} title={t.verdictsTitle} />
        <div className="tickets">
          {items.map(([tone, name, alt, d], i) => (
            <article key={name} className={`ticket ${tone}`}>
              <div className="stub">
                <span className="adm">{String(i + 1).padStart(2, '0')}</span>
                <Mark tone={tone} size={40} />
              </div>
              <div className="body">
                <p className="alt">{alt}</p>
                <h3>{name}</h3>
                <p>{d}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function How({ t }: { t: Dict }) {
  const steps: [string, string, React.ReactElement][] = [
    [t.how1, t.how1d, <ArtRead key="1" />],
    [t.how2, t.how2d, <ArtConfirm key="2" />],
    [t.how3, t.how3d, <ArtRegister key="3" />],
    [t.how4, t.how4d, <ArtVoice key="4" />],
  ]
  return (
    <section className="how" id="how">
      <div className="wrap">
        <SectionHead kicker={t.howKicker} title={t.howTitle} light />
        <ol className="film">
          {steps.map(([h, d, art], i) => (
            <li key={i}>
              <div className="frame-art">{art}<span className="fno">{i + 1}</span></div>
              <h3>{h}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

/* Line drawings for the four frames: one saffron stroke, nothing else. */
const art = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
function ArtRead() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <rect x="38" y="8" width="44" height="74" rx="8" {...art} />
      <rect x="46" y="22" width="28" height="40" rx="3" {...art} strokeDasharray="3 3" />
      {[30, 40, 50].map((y) => <circle key={y} cx="60" cy={y} r="4" {...art} />)}
      <path d="M42 42h36" {...art} className="scanline" />
    </svg>
  )
}
function ArtConfirm() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <rect x="22" y="22" width="76" height="22" rx="5" {...art} />
      <text x="30" y="38" className="artcode">AT2601081A</text>
      <rect x="22" y="54" width="76" height="14" rx="4" {...art} opacity=".5" />
      <path d="M88 70l10-10 5 5-10 10h-5z" {...art} />
    </svg>
  )
}
function ArtRegister() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <path d="M18 18h38c4 0 4 4 4 4v56s0-4-4-4H18zM102 18H64c-4 0-4 4-4 4v56s0-4 4-4h38z" {...art} />
      {[30, 38, 46, 54].map((y) => <path key={y} d={`M26 ${y}h24M70 ${y}h24`} {...art} opacity=".55" />)}
      <circle cx="84" cy="58" r="10" {...art} />
      <path d="M91 65l9 9" {...art} />
    </svg>
  )
}
function ArtVoice() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <path d="M30 38h12l16-13v40L42 52H30z" {...art} />
      <path d="M68 34a14 14 0 0 1 0 22M76 26a26 26 0 0 1 0 38M84 18a38 38 0 0 1 0 54" {...art} className="waves" />
    </svg>
  )
}

function Credits({ t }: { t: Dict }) {
  const rows: [string, string, string?][] = [
    [t.cList, t.cListV, SOURCE_NSQ],
    [t.cBans, t.cBansV, SOURCE_FDC],
    [t.cRead, t.cReadV],
    [t.cVoice, t.cVoiceV],
    [t.cBuilt, t.cBuiltV],
    [t.cPhoto, t.cPhotoV],
    [t.cCode, t.cCodeV, 'https://github.com/lcbasu/dawa-check'],
  ]
  return (
    <section className="credits" id="sources">
      <div className="wrap narrow">
        <SectionHead kicker={t.creditsKicker} title={t.sourcesTitle} />
        <dl>
          {rows.map(([k, v, href]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{href ? <a href={href} target="_blank" rel="noreferrer">{v}</a> : v}</dd>
            </div>
          ))}
        </dl>
        <p className="privacy">{t.privacy}</p>
      </div>
    </section>
  )
}



function Result({ t, lang, form, result, onAgain, onOpenCabinet }: { t: Dict; lang: Lang; form: Form; result: CheckResult; onAgain: () => void; onOpenCabinet: () => void }) {
  const [added, setAdded] = useState(false)
  const v = result.batch.verdict
  const top = result.batch.hits[0]
  const bans = result.combination.banned
  const general = bans.filter((b) => !b.dosage_form)
  const formOnly = bans.filter((b) => b.dosage_form)
  const tone: Tone = v === 'flagged' || v === 'listed' || general.length > 0 ? 'bad' : v === 'clear' ? 'good' : 'warn'

  return (
    <section className={`result ${tone}`} aria-live="polite">
      <div className={`verdict-card ${tone}`}>
        <div className="vc-top">
          <Mark tone={tone} size={58} />
          <p className="batch-echo"><span>{t.yourBatch}</span> <span className="stamp code">{form.batch}</span></p>
        </div>
        <h1>{t[v]}</h1>
        <p className="sub">{t[`${v}Sub` as keyof Dict]}</p>
        {general.length > 0 && (
          <div className="also">
            <Mark tone="bad" size={30} />
            <div>
              <h2>{t.banned}</h2>
              <p className="sub">{t.bannedSub}</p>
            </div>
          </div>
        )}
      </div>

      <Listen
        t={t}
        lang={lang}
        payload={{ verdict: v, banned: general.length > 0, product: top?.product_name, batch: form.batch, month: top?.report_month, reason: top?.reason ?? undefined }}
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
            <p className="note">+{result.batch.hits.length - 1}: {result.batch.hits.slice(1, 4).map((h) => `${h.batch_no} (${company(h.manufacturer)})`).join(', ')}</p>
          )}
          <a className="more" href={SOURCE_NSQ} target="_blank" rel="noreferrer">{t.viewSource} ↗</a>
        </section>
      )}

      {general.length > 0 && (
        <section className="detail">
          <h2>{t.banTitle}</h2>
          {general.map((b) => (
            <p key={b.notification + b.combination}>{b.combination}<br /><span className="note">{b.notification}, {fmtDay(b.notified_on, lang)}</span></p>
          ))}
          <a className="more" href={SOURCE_FDC} target="_blank" rel="noreferrer">{t.viewSource} ↗</a>
        </section>
      )}

      {general.length === 0 && formOnly.length > 0 && (
        <section className="detail">
          <h2>{t.formBanned}</h2>
          {formOnly.map((b) => (
            <p key={b.notification + b.dosage_form}>{t.onlyAs} {b.dosage_form}<br /><span className="note">{b.combination}, {b.notification}</span></p>
          ))}
        </section>
      )}

      {bans.length === 0 && result.combination.checked && <p className="note ok">✓ {t.comboOk}</p>}

      <div className="save-row">
        {added ? (
          <button className="pill-btn" onClick={onOpenCabinet}>✓ {t.added} · {t.cabOpen}</button>
        ) : (
          <button
            className="pill-btn"
            onClick={() => {
              cabinet.add([{ id: newId(), batch: form.batch.trim().toUpperCase(), manufacturer: form.manufacturer.trim(), product: result.batch.hits[0]?.product_name ?? '', salts: form.salts.split(/\n|\+/).map((x) => x.trim()).filter(Boolean), expiry: '', addedAt: new Date().toISOString() }])
              setAdded(true)
            }}
          >
            + {t.addToCabinet}
          </button>
        )}
      </div>
      <button className="secondary" onClick={onAgain}>{t.again}</button>
      <p className="note center">
        {fill(t.checkedAgainst, {
          n: num(result.data.alerts, lang),
          from: fmtMonth(result.data.first_month, lang),
          to: fmtMonth(result.data.last_month, lang),
          c: result.data.banned_combinations,
        })}
      </p>
    </section>
  )
}

