// Server-side LLM helper. The API key lives only in Edge Function secrets, never in the frontend.
//
// Env vars:
//   LLM_PROVIDER  "anthropic" (default) or "gemini"
//   LLM_API_KEY   provider API key (required)
//   LLM_MODEL     model id (defaults: claude-opus-5-5 / gemini-3.5-flash). Must match the provider.
import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0'

const DEFAULT_MODEL = 'claude-opus-5-5'

// Models that accept server-side refusal fallbacks (`fallbacks: "default"`). If the model
// declines a request on safety grounds, the API retries it on a suitable fallback model
// inside the same call. Other models are called without it.
const FALLBACK_MODELS = new Set([
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
  'claude-fable-5-1',
  'claude-fable-5-2',
])

export interface CallLLMOptions {
  system: string
  prompt: string
  /** Free-text description or JSON Schema of the expected output, appended to the system prompt. */
  jsonSchemaHint?: string
  maxTokens?: number
  /**
   * Give up after this long (default 120s), retries included. Supabase cuts a request off at
   * 150s with a bare 504, so stopping first lets callers return a clear error instead.
   */
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 120_000

export class LLMError extends Error {
  constructor(
    message: string,
    public raw?: string,
  ) {
    super(message)
    this.name = 'LLMError'
  }
}

/**
 * Calls the configured LLM, asks for JSON only, and returns the parsed value.
 * Throws LLMError if the model refuses, is truncated, or returns invalid JSON.
 *
 * TODO: validate the parsed output with a Zod schema per call site
 *       (e.g. callLLM(...).then((x) => ParsedResumeSchema.parse(x))) instead of trusting the cast.
 */
export async function callLLM<T = unknown>(opts: CallLLMOptions): Promise<T> {
  const provider = (Deno.env.get('LLM_PROVIDER') ?? 'anthropic').toLowerCase()
  const apiKey = Deno.env.get('LLM_API_KEY')
  if (!apiKey) throw new LLMError('LLM_API_KEY is not set (supabase secrets set LLM_API_KEY=...)')

  const system = [
    opts.system,
    'Respond with a single valid JSON value only. No prose, no explanations, no markdown code fences.',
    opts.jsonSchemaHint ? `The JSON must match this shape:\n${opts.jsonSchemaHint}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')

  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  let text: string
  try {
    switch (provider) {
      case 'anthropic':
        text = await callAnthropic(apiKey, system, opts.prompt, opts.maxTokens ?? 16000, deadline)
        break
      case 'gemini':
        text = await callGemini(apiKey, system, opts.prompt, opts.maxTokens ?? 16000, deadline)
        break
      default:
        throw new LLMError(`Unsupported LLM_PROVIDER "${provider}". Use "anthropic" or "gemini".`)
    }
  } catch (err) {
    if (err instanceof LLMError) throw err
    const name = err instanceof Error ? err.name : ''
    if (/timeout|abort/i.test(name)) {
      throw new LLMError(
        `The LLM did not answer within ${Math.round(timeoutMs / 1000)}s. Try again, or use a faster LLM_MODEL.`,
      )
    }
    throw err
  }

  return parseJson<T>(text)
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash'

/** Gemini via its REST API (no SDK). Free-tier keys from https://aistudio.google.com work. */
async function callGemini(
  apiKey: string,
  system: string,
  prompt: string,
  maxTokens: number,
  deadline: number,
) {
  const model = Deno.env.get('LLM_MODEL') || DEFAULT_GEMINI_MODEL
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const init = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
    }),
  }

  // Every attempt is cut off at the overall deadline.
  const attempt = () =>
    fetch(url, { ...init, signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) })

  // 429 (rate limit) and 503 (overloaded) are usually momentary: retry with backoff, but only
  // while there is still a realistic amount of time left for another attempt.
  let res = await attempt()
  for (const waitMs of [2000, 5000, 10000]) {
    if (res.status !== 503 && res.status !== 429) break
    if (deadline - Date.now() < waitMs + 20_000) break
    await new Promise((r) => setTimeout(r, waitMs))
    res = await attempt()
  }
  if (!res.ok) {
    throw new LLMError(`Gemini ${res.status}: ${(await res.text()).slice(0, 400)}`)
  }

  const data = await res.json()
  const candidate = data?.candidates?.[0]
  if (!candidate) {
    const reason = data?.promptFeedback?.blockReason
    throw new LLMError(`Gemini returned no answer${reason ? ` (blocked: ${reason})` : ''}`)
  }
  if (candidate.finishReason === 'MAX_TOKENS') {
    throw new LLMError('LLM output was truncated (max_tokens reached); raise maxTokens')
  }
  const text = (candidate.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('')
  if (!text) throw new LLMError(`Gemini returned empty output (${candidate.finishReason ?? '?'})`)
  return text
}

async function callAnthropic(
  apiKey: string,
  system: string,
  prompt: string,
  maxTokens: number,
  deadline: number,
) {
  const model = Deno.env.get('LLM_MODEL') || DEFAULT_MODEL
  const client = new Anthropic({ apiKey })

  const response = await client.beta.messages.create(
    {
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
      ...(FALLBACK_MODELS.has(model)
        ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
        : {}),
    },
    { timeout: Math.max(1, deadline - Date.now()), maxRetries: 0 },
  )

  if (response.stop_reason === 'refusal') {
    throw new LLMError(
      `LLM refused the request (${response.stop_details?.category ?? 'no category'})`,
    )
  }
  if (response.stop_reason === 'max_tokens') {
    throw new LLMError('LLM output was truncated (max_tokens reached); raise maxTokens')
  }

  return response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
}

function parseJson<T>(text: string): T {
  // Be forgiving about a stray ```json fence even though we asked for none.
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  try {
    return JSON.parse(cleaned) as T
  } catch (err) {
    const preview = cleaned.length > 300 ? `${cleaned.slice(0, 300)}…` : cleaned
    throw new LLMError(
      `LLM returned invalid JSON: ${(err as Error).message}. Output started with: ${preview}`,
      text,
    )
  }
}
