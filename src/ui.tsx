// Small pieces shared by the home page, the single check and the medicine cabinet.
import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from './api'
import type { Dict, Lang } from './i18n'

export type Tone = 'bad' | 'warn' | 'good'

export const locale = (lang: Lang) => (lang === 'hi' ? 'hi-IN' : 'en-IN')
export const num = (n: number, lang: Lang) => n.toLocaleString(locale(lang))
export const fmtMonth = (m: string | undefined, lang: Lang) => {
  if (!m) return ''
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(locale(lang), { month: 'short', year: 'numeric', timeZone: 'UTC' })
}
export const fmtMonthLong = (m: string, lang: Lang) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(locale(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
export const fmtDay = (d: string, lang: Lang) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const company = (s: string) => s.split(/,|\(|;/)[0].trim()

/** The verdict mark: one filled circle, one glyph. Used for the brand, every verdict and the hero card. */
export function Mark({ tone, size = 40 }: { tone: Tone; size?: number }) {
  return (
    <svg className={`mark ${tone}`} viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill="currentColor" />
      {tone === 'good' && <path d="M12.5 20.5l5 5L28 15" stroke="#fff" strokeWidth="3.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
      {tone === 'bad' && (
        <>
          <path d="M20 10.5v12" stroke="#fff" strokeWidth="3.8" strokeLinecap="round" />
          <circle cx="20" cy="28.6" r="2.3" fill="#fff" />
        </>
      )}
      {tone === 'warn' && <path d="M13 20h14" stroke="#fff" strokeWidth="3.8" strokeLinecap="round" />}
    </svg>
  )
}

export function Wave() {
  return (
    <svg viewBox="0 0 20 14" width="18" height="13" aria-hidden="true">
      {[2, 6, 10, 14, 18].map((x, i) => (
        <rect key={x} x={x - 1} y={[4, 1, 3, 0, 5][i]} width="2" height={[6, 12, 8, 14, 4][i]} rx="1" fill="currentColor" />
      ))}
    </svg>
  )
}

export function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx="12" cy="13.2" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

export function Listen({ t, lang, payload }: { t: Dict; lang: Lang; payload: Record<string, unknown> }) {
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
  const mine = lang
  const other: Lang = lang === 'hi' ? 'en' : 'hi'
  const on = (c: string) => playing === c
  return (
    <div className="listen">
      <button className="primary" onClick={() => play(mine)} aria-pressed={on(mine)}>
        {on(mine) && loading ? <span className="spin" /> : <Wave />} {on(mine) && !loading ? t.stop : t.listen}
      </button>
      <button className="pill-btn" onClick={() => play(other)} lang={other} aria-pressed={on(other)}>
        {on(other) ? t.stop : other === 'hi' ? t.listenHindi : t.listenEnglish}
      </button>
      {msg && <p className="note">{msg}</p>}
    </div>
  )
}

/** A thin rule with the saffron sun in the middle, the poster's printer's ornament. */
export function Flourish({ light = false }: { light?: boolean }) {
  return (
    <div className={`flourish${light ? ' light' : ''}`} aria-hidden="true">
      <i />
      <Sun size={18} />
      <i />
    </div>
  )
}

export function SectionHead({ kicker, title, light = false }: { kicker: string; title: string; light?: boolean }) {
  return (
    <header className={`shead${light ? ' light' : ''}`}>
      <p className="eyebrow">{kicker}</p>
      <h2>{title}</h2>
      <Flourish light={light} />
    </header>
  )
}

/** Brand mark: a small saffron sun, the poster's sunburst at icon size. */
export function Sun({ size = 24 }: { size?: number }) {
  return (
    <svg className="sunmark" viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <rect key={i} x="19.2" y="1" width="1.6" height="7" rx=".8" fill="currentColor" transform={`rotate(${i * 22.5} 20 20)`} />
      ))}
      <circle cx="20" cy="20" r="9.5" fill="currentColor" />
    </svg>
  )
}
