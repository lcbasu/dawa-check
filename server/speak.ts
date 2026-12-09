import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly'

// Amazon Polly reads the verdict aloud. Kajal speaks both Hindi and Indian English.
const client = new PollyClient({ region: process.env.AWS_REGION ?? 'us-east-1' })
const cache = new Map<string, Uint8Array>()

export async function speak(text: string, lang: 'hi-IN' | 'en-IN'): Promise<Uint8Array> {
  const key = `${lang}:${text}`
  const hit = cache.get(key)
  if (hit) return hit
  const res = await client.send(
    new SynthesizeSpeechCommand({
      Engine: 'neural',
      VoiceId: 'Kajal',
      LanguageCode: lang,
      OutputFormat: 'mp3',
      Text: text,
    }),
  )
  const audio = await res.AudioStream!.transformToByteArray()
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  cache.set(key, audio)
  return audio
}
