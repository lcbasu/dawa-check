export type Verdict = 'flagged' | 'listed' | 'check_maker' | 'lookalike' | 'clear'

export interface Hit {
  id: number
  kind: 'nsq' | 'spurious'
  report_month: string
  product_name: string
  brand_name: string | null
  batch_no: string
  mfg_date: string | null
  expiry_date: string | null
  manufacturer: string
  reason: string | null
  reported_by: string | null
  firm_reply: string | null
  remarks: string | null
  exact_batch: boolean
  maker_similarity: number | null
}

export interface CheckResult {
  batch: { verdict: Verdict; hits: Hit[] }
  combination: {
    checked: boolean
    banned: { combination: string; notification: string; notified_on: string; source_url: string; dosage_form: string | null }[]
  }
  data: { alerts: number; first_month: string; last_month: string; banned_combinations: number }
}

export interface Label {
  batch_no: string | null
  manufacturer: string | null
  product_name: string | null
  brand_name: string | null
  salts: { name: string; strength: string | null }[]
  mfg_date: string | null
  expiry_date: string | null
  is_medicine_label: boolean
  unreadable: string[]
}

export interface CabinetItemResult {
  id: string
  verdict: Verdict | 'no_batch'
  hits: Hit[]
  banned: CheckResult['combination']['banned']
  expiry: { month: string | null; status: 'expired' | 'soon' | 'ok' | 'unknown' }
  salts: string[]
}

export interface CabinetResult {
  items: CabinetItemResult[]
  shared: { salt: string; ids: string[] }[]
  summary: { total: number; failed: number; check: number; expired: number; soon: number; banned: number; shared: number }
  data: CheckResult['data']
}

export interface Stats {
  alerts: number
  nsq: number
  spurious: number
  first_month: string
  last_month: string
  banned_combinations: number
  last_sync: string | null
  by_year: { year: number; n: number }[]
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, init)
  } catch {
    throw new ApiError('offline', 0)
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ApiError(body.message ?? 'error', res.status)
  }
  return res.json() as Promise<T>
}

export const api = {
  stats: () => call<Stats>('/stats'),
  recent: () => call<Hit[]>('/recent'),
  check: (body: { batch: string; manufacturer?: string; product?: string; salts?: string[] }) =>
    call<CheckResult>('/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  readLabels: (blob: Blob) => call<{ items: Label[] }>('/read-label', { method: 'POST', headers: { 'content-type': blob.type }, body: blob }),
  cabinet: (items: { id: string; batch?: string; manufacturer?: string; product?: string; salts?: string[]; expiry?: string }[]) =>
    call<CabinetResult>('/cabinet/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) }),
  pushKey: () => call<{ key: string | null }>('/push/key'),
  watch: (body: { subscription: PushSubscriptionJSON; lang: string; items: { batch: string; manufacturer?: string; label?: string }[] }) =>
    call<{ watching: number }>('/watch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  unwatch: (endpoint: string) => call<{ ok: boolean }>('/watch/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint }) }),
  watchTest: (endpoint: string) => call<{ sent: boolean; reason?: string }>('/watch/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint }) }),
  speak: async (body: Record<string, unknown>) => {
    const res = await fetch('/api/speak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).message ?? 'error', res.status)
    return res.blob()
  },
}

/** Shrink a phone photo to at most 2000px on the long side, as JPEG: faster upload, cheaper read, same legibility. */
export async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height)) // several strips in one photo need a little more resolution
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.85))
}
