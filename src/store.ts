// The family's medicines, kept on this phone only (localStorage). The server sees them
// only when it checks them, and, if alerts are on, as batch numbers to watch.
import { useEffect, useState } from 'react'
import type { Label } from './api'

export interface CabItem {
  id: string
  batch: string
  manufacturer: string
  product: string
  salts: string[]
  expiry: string
  addedAt: string
}

const KEY = 'dawa.cabinet.v1'

const read = (): CabItem[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const blankItem = (): CabItem => ({ id: newId(), batch: '', manufacturer: '', product: '', salts: [], expiry: '', addedAt: new Date().toISOString() })

export function fromLabel(l: Label): CabItem {
  return {
    ...blankItem(),
    batch: (l.batch_no ?? '').toUpperCase(),
    manufacturer: l.manufacturer ?? '',
    // The brand is what people recognise on the shelf; the generic name lives in the ingredients.
    product: (l.brand_name || l.product_name || '').trim(),
    salts: l.salts.map((s) => [s.name, s.strength].filter(Boolean).join(' ')),
    expiry: l.expiry_date ?? '',
  }
}

export const itemName = (i: CabItem, fallback: string) => i.product.trim() || fallback

/** Shared across components: one list, persisted, and kept in step between tabs. */
let items: CabItem[] = typeof localStorage === 'undefined' ? [] : read()
const subs = new Set<(v: CabItem[]) => void>()
function set(next: CabItem[]) {
  items = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage full or blocked */ }
  subs.forEach((f) => f(next))
}
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { items = read(); subs.forEach((f) => f(items)) } })

export const cabinet = {
  all: () => items,
  add: (more: CabItem[]) => {
    // The same batch from the same company is one medicine: keep the newer reading.
    const key = (i: CabItem) => `${i.batch.replace(/[^A-Z0-9]/gi, '').toUpperCase()}|${i.manufacturer.toLowerCase().slice(0, 12)}`
    const fresh = more.filter((m) => m.batch.trim() || m.product.trim())
    const keys = new Set(fresh.map(key))
    set([...fresh, ...items.filter((i) => !keys.has(key(i)))])
  },
  remove: (id: string) => set(items.filter((i) => i.id !== id)),
  clear: () => set([]),
}

export function useCabinet() {
  const [v, setV] = useState(items)
  useEffect(() => {
    subs.add(setV)
    return () => { subs.delete(setV) }
  }, [])
  return v
}

// ---- Web Push ----

export type PushSupport = 'ok' | 'ios-install' | 'unsupported'

export function pushSupport(): PushSupport {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
  if (ios && !standalone) return 'ios-install'
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? 'ok' : 'unsupported'
}

export async function registration() {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js', { scope: '/' })
}

export async function currentSubscription() {
  const reg = await registration()
  return reg ? reg.pushManager.getSubscription() : null
}

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

/** Ask permission and subscribe. Returns null if the person said no. */
export async function subscribe(publicKey: string) {
  if ((await Notification.requestPermission()) !== 'granted') return null
  const reg = await registration()
  if (!reg) return null
  await navigator.serviceWorker.ready
  return (await reg.pushManager.getSubscription()) ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) })
}
