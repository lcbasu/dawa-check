// What the app says aloud. Fixed templates; only short, cleaned fields are filled in.

export interface SpeechInput {
  lang: 'hi-IN' | 'en-IN'
  verdict: 'flagged' | 'listed' | 'check_maker' | 'lookalike' | 'clear'
  banned: boolean
  product?: string
  batch?: string
  month?: string
  reason?: string
}

const tidy = (s = '', max = 80) => s.replace(/[<>{}\[\]\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

// Spell a batch code character by character so it is heard clearly.
const spell = (b = '') => tidy(b, 20).split('').filter((ch) => /[A-Za-z0-9]/.test(ch)).join(' ')

function monthName(m = '', lang: 'hi-IN' | 'en-IN') {
  const [y, mo] = m.split('-').map(Number)
  if (!y || !mo) return ''
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(lang === 'hi-IN' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export function speechText(i: SpeechInput): string {
  const product = tidy(i.product)
  const batch = spell(i.batch)
  const month = monthName(i.month, i.lang)
  const parts: string[] = []
  if (i.lang === 'hi-IN') {
    if (i.verdict === 'flagged')
      parts.push(`सावधान। ${product} का बैच ${batch} सरकारी जाँच में फ़ेल हुआ है। यह ${month} की CDSCO सूची में है। इस दवा को न लें, और अपने केमिस्ट या डॉक्टर को दिखाएँ।`)
    else if (i.verdict === 'listed')
      parts.push(`बैच नंबर ${batch} सरकार की फ़ेल सूची में है। पैक पर कंपनी का नाम नीचे दी चेतावनी से मिलाएँ। अगर वही है, तो यह दवा न लें और केमिस्ट को दिखाएँ।`)
    else if (i.verdict === 'check_maker')
      parts.push(`इसी बैच नंबर ${batch} की एक दवा सरकारी जाँच में फ़ेल हुई है, पर कंपनी का नाम मेल नहीं खाता। पैक पर कंपनी का नाम ध्यान से मिलाएँ, और केमिस्ट से पूछें।`)
    else if (i.verdict === 'lookalike')
      parts.push(`बैच नंबर ${batch} सूची में नहीं मिला, पर एक मिलता-जुलता बैच नंबर फ़ेल सूची में है। पैक पर हर अक्षर दोबारा जाँचें, जैसे शून्य और ओ।`)
    else parts.push(`अच्छी ख़बर। बैच ${batch} सरकारी फ़ेल सूची में नहीं है।`)
    if (i.banned) parts.push('ध्यान दें: इन दवाओं का यह मिश्रण भारत सरकार ने प्रतिबंधित किया है। डॉक्टर से बात करें।')
  } else {
    if (i.verdict === 'flagged')
      parts.push(`Warning. Batch ${batch} of ${product} failed a government quality test. It is on the CDSCO alert for ${month}. Do not take it, and show it to your chemist or doctor.`)
    else if (i.verdict === 'listed')
      parts.push(`Batch ${batch} is on the government's failed list. Check that the company on your pack matches the alert. If it does, do not take it, and show it to your chemist.`)
    else if (i.verdict === 'check_maker')
      parts.push(`A medicine with the same batch number, ${batch}, failed a government test, but the company name does not match. Compare the company name on your pack, and ask your chemist.`)
    else if (i.verdict === 'lookalike')
      parts.push(`Batch ${batch} is not on the list, but a batch that looks almost the same is. Check each character on the pack again, such as zero and the letter O.`)
    else parts.push(`Good news. Batch ${batch} is not on the government's failed list.`)
    if (i.banned) parts.push('Also note: the Government of India has banned this combination of medicines. Please talk to your doctor.')
  }
  return parts.join(' ')
}
