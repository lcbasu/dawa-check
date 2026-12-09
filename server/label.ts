import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { z } from 'zod'

// Amazon Nova reads the label. It only transcribes: it never decides whether a
// medicine is safe. The user checks what it read before anything is matched.
const region = process.env.BEDROCK_REGION ?? process.env.AWS_REGION ?? 'ap-south-1'
const modelId = process.env.BEDROCK_MODEL_ID ?? process.env.AI_MODEL_ID ?? 'global.amazon.nova-2-lite-v1:0'
const client = new BedrockRuntimeClient({ region })

export const Label = z.object({
  batch_no: z.string().nullable(),
  manufacturer: z.string().nullable(),
  product_name: z.string().nullable(),
  brand_name: z.string().nullable(),
  salts: z.array(z.object({ name: z.string(), strength: z.string().nullable() })).default([]),
  mfg_date: z.string().nullable(),
  expiry_date: z.string().nullable(),
  is_medicine_label: z.boolean(),
  unreadable: z.array(z.string()).default([]),
})
export type Label = z.infer<typeof Label>

const INSTRUCTIONS = `You transcribe Indian medicine packaging (strips, bottles, cartons). Read only what is printed.
The photo may show one pack or several laid side by side. Return one JSON object and nothing else:
{"items": [ ...one object per distinct pack... ]}
Two strips of the same medicine with the same batch number are one item. Each item has these keys:
- batch_no: the code after "B.No.", "Batch No.", "Lot", "B.N." or similar. Copy every character exactly; keep letters and digits as printed.
- manufacturer: the company after "Mfd. by", "Manufactured by" or "Mkt. by" (prefer "Mfd. by"). Company name only, no address.
- product_name: a short generic name with dosage form, e.g. "Paracetamol Tablets IP 500 mg". Not the composition sentence.
- brand_name: the brand in large type, if any.
- salts: every active ingredient in the composition, each {"name", "strength"} e.g. {"name":"Chlorpheniramine Maleate IP","strength":"2 mg"}.
- mfg_date, expiry_date: as printed, e.g. "03/2026".
- is_medicine_label: false if the photo is not medicine packaging.
- unreadable: names of the fields above you could not read with confidence.
Use null for anything not visible. Never guess a character: if a character is unclear, still give your best reading and add the field to "unreadable".`

export const Labels = z.object({ items: z.array(Label).max(12) })

/** Every pack in the photo, in reading order. An empty list means no medicine packaging was found. */
export async function readLabels(image: Uint8Array, format: 'jpeg' | 'png' | 'webp'): Promise<Label[]> {
  const res = await client.send(
    new ConverseCommand({
      modelId,
      system: [{ text: INSTRUCTIONS }],
      messages: [
        {
          role: 'user',
          content: [{ image: { format, source: { bytes: image } } }, { text: 'Transcribe every medicine pack in this photo as JSON.' }],
        },
      ],
      inferenceConfig: { maxTokens: 3000, temperature: 0 },
    }),
  )
  const text = res.output?.message?.content?.map((c) => c.text ?? '').join('') ?? ''
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  // Tolerate a single bare label, which some replies still return for a one-pack photo.
  const items = Labels.parse(Array.isArray(json?.items) ? json : { items: [json] }).items
  return items.filter((i) => i.is_medicine_label && (i.batch_no || i.product_name || i.brand_name))
}
