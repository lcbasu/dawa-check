import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly'
import type { Lang } from '../shared/langs.js'

// Amazon Polly reads the verdict aloud. Kajal speaks both Hindi and Indian English.
const client = new PollyClient({ region: process.env.AWS_REGION ?? 'ap-south-1' })
const cache = new Map<string, Uint8Array>()

export async function speak(text: string, lang: Lang): Promise<Uint8Array> {
  const key = `${lang}:${text}`
  const hit = cache.get(key)
  if (hit) return hit
  const res = await client.send(
    new SynthesizeSpeechCommand({ Engine: 'neural', VoiceId: 'Kajal', LanguageCode: lang === 'hi' ? 'hi-IN' : 'en-IN', OutputFormat: 'mp3', Text: text }),
  )
  const audio = await res.AudioStream!.transformToByteArray()
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  cache.set(key, audio)
  return audio
}
