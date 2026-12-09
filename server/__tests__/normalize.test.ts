import { describe, expect, it } from 'vitest'
import { batchKey, batchSkeleton, manufacturerKey, reportMonth, saltKey, saltName } from '../normalize.js'
import { toRow } from '../cdsco.js'
import { speechText } from '../speech.js'

describe('batch numbers', () => {
  it('keeps only letters and digits', () => {
    expect(batchKey(' at-2601/081 a ')).toBe('AT2601081A')
  })
  it('folds look-alike characters so OCR slips still meet', () => {
    expect(batchSkeleton('B0S25OO3')).toBe(batchSkeleton('BDS25003'))
    expect(batchSkeleton('SR-24I17')).toBe(batchSkeleton('5R24117'))
  })
})

describe('manufacturers', () => {
  it('drops the address and legal suffixes', () => {
    expect(manufacturerKey('Orchid Bio-Tech Ltd.  ,65, Peerpura-Delhi Highway, Roorkee')).toBe('orchid')
    expect(manufacturerKey('M/s. ADDII biotech Pvt. Ltd. ,Vill. Kaundi')).toBe('addii')
  })
})

describe('months', () => {
  it('reads CDSCO month labels', () => {
    expect(reportMonth('OCT-2026')).toBe('2026-10-01')
    expect(reportMonth('nonsense')).toBeNull()
  })
})

describe('salts', () => {
  it('ignores salt forms, strengths and pharmacopoeia marks', () => {
    expect(saltName('Chlorpheniramine Maleate IP 2mg')).toBe('chlorpheniramine')
    expect(saltName('Paracetamol IP 325 mg')).toBe('paracetamol')
  })
  it('keeps an active that is only "noise" words', () => {
    expect(saltName('Sodium Citrate IP 55mg')).toBe('sodium citrate')
  })
  it('matches a combination whatever the order or spelling', () => {
    expect(saltKey(['Phenylephrine HCl 5mg', 'Acetaminophen 325mg', 'Chlorphenamine Maleate 2mg'])).toBe(
      saltKey(['Paracetamol', 'Chlorpheniramine', 'Phenylephrine']),
    )
  })
})

describe('CDSCO rows', () => {
  it('maps an NSQ row and skips one without a batch', () => {
    const r = toRow('nsq', {
      str_product_name: 'Pregabalin Capsules IP 300 mg',
      str_batch_no: '531-761',
      dt_reporting_month_year: 'OCT-2026',
      str_manufactured_by: 'Signature Phytochemical Industries ,122, MI, Selaqui',
      str_nsq_result: 'Fails assay',
      str_brand_name: 'NA',
    })
    expect(r?.batch_key).toBe('531761')
    expect(r?.brand_name).toBeNull()
    expect(r?.report_month).toBe('2026-10-01')
    expect(toRow('nsq', { str_product_name: 'X', str_batch_no: 'NA', dt_reporting_month_year: 'OCT-2026' })).toBeNull()
  })
})

describe('speech', () => {
  it('spells the batch and never reads raw markup', () => {
    const t = speechText({ lang: 'en-IN', verdict: 'flagged', banned: false, product: 'Syrup <b>', batch: 'AB-12', month: '2026-10' })
    expect(t).toContain('A B 1 2')
    expect(t).not.toContain('<')
  })
})
