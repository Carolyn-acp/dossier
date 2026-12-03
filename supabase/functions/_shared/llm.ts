// Server-side LLM helper. The API key lives only in Edge Function secrets, never in the frontend.
//
// Env vars:
//   LLM_PROVIDER  "anthropic" (default) or "groq"
//   LLM_API_KEY   provider API key (required)
//   LLM_MODEL     model id (defaults: claude-opus-5-5 / openai/gpt-oss-120b). Must match the provider.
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
      case 'groq':
        text = await callGroq(apiKey, system, opts.prompt, opts.maxTokens ?? 16000, deadline)
        break
      default:
        throw new LLMError(`Unsupported LLM_PROVIDER "${provider}". Use "anthropic" or "groq".`)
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

const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b'
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
// gpt-oss models think before answering, and that thinking counts towards the token limit.
// Keep it short and leave room for it so the JSON answer isn't cut off.
const REASONING_HEADROOM = 4096
const GROQ_MAX_COMPLETION_TOKENS = 65_536

/**
 * Groq via its OpenAI-compatible REST API (no SDK). Free keys from https://console.groq.com/keys
 * work, within the per-model rate limits shown at https://console.groq.com/settings/limits.
 */
async function callGroq(
  apiKey: string,
  system: string,
  prompt: string,
  maxTokens: number,
  deadline: number,
) {
  const model = Deno.env.get('LLM_MODEL') || DEFAULT_GROQ_MODEL
  const reasoning = model.startsWith('openai/gpt-oss')
  const init = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      // JSON mode: the reply is guaranteed to be valid JSON.
      response_format: { type: 'json_object' },
      max_completion_tokens: Math.min(
        maxTokens + (reasoning ? REASONING_HEADROOM : 0),
        GROQ_MAX_COMPLETION_TOKENS,
      ),
      ...(reasoning ? { reasoning_effort: 'low', include_reasoning: false } : {}),
    }),
  }

  // Every attempt is cut off at the overall deadline.
  const attempt = () =>
    fetch(GROQ_URL, { ...init, signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) })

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
    const detail = (await res.text()).slice(0, 400)
    if (res.status === 413 || res.status === 429) {
      throw new LLMError(
        `Groq rate limit reached for ${model} (HTTP ${res.status}). Wait a minute and try again, ` +
          `or pick a model with higher limits. ${detail}`,
      )
    }
    throw new LLMError(`Groq ${res.status}: ${detail}`)
  }

  const data = await res.json()
  const choice = data?.choices?.[0]
  if (!choice) throw new LLMError('Groq returned no answer')
  if (choice.finish_reason === 'length') {
    throw new LLMError('LLM output was truncated (max_tokens reached); raise maxTokens')
  }
  const text: string = choice.message?.content ?? ''
  if (!text) throw new LLMError(`Groq returned empty output (${choice.finish_reason ?? '?'})`)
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
