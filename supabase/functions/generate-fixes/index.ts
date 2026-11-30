// Accepts { resumeId, jobId }, compares the resume with the job using the LLM, stores the result in
// `fix_suggestions` and returns a FixSuggestion. Suggestions only; nothing is changed or submitted.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { HttpError, isRecord, serve } from '../_shared/http.ts'
import { callLLM, LLMError } from '../_shared/llm.ts'
import type { FixSuggestion } from '../_shared/types.ts'

const MAX_JOB_CHARS = 8_000
const MAX_RESUME_CHARS = 20_000
const IMPORTANCE = new Set(['high', 'medium', 'low'])

const SYSTEM = `You are an honest resume coach helping a student tailor a resume to one job.
Rules:
- NEVER invent experience, tools, numbers, or achievements. Only suggest wording that is true given the resume.
- "missingKeywords": skills or terms the job asks for that the resume does not show. For each, the "tip" must say
  how to show it ONLY if the candidate plausibly has it (e.g. "if you used X in project Y, mention it there"), or
  say plainly that it looks like a real gap to learn. Do not tell the candidate to claim skills they lack.
- "bulletRewrites": improve existing bullets only. Refer to a bullet by section ("experience" or "projects"),
  itemIndex and bulletIndex (0-based, from the numbered lists provided). Keep facts the same; make wording
  stronger and closer to the job's language. Only rewrite bullets that genuinely benefit. Zero rewrites is fine.
- "overallNote": 1 to 2 sentences, honest overall fit and the single most useful change.
- Keep it concise: at most 10 keywords and 8 rewrites.`

const SHAPE = `{
  "missingKeywords": { "keyword": string, "importance": "high"|"medium"|"low", "tip": string }[],
  "bulletRewrites": { "section": "experience"|"projects", "itemIndex": number, "bulletIndex": number,
                      "suggested": string, "reason": string }[],
  "overallNote": string
}`

type Section = { bullets?: unknown }[]

const strOr = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** Numbered bullet lists so the model can reference exact indices. */
function numbered(label: string, items: Section, nameKey: string, subKey: string): string {
  if (!items.length) return `${label}: (none parsed)`
  return [
    `${label}:`,
    ...items.map((item, i) => {
      const rec = item as Record<string, unknown>
      const head = `[${i}] ${strOr(rec[subKey])} @ ${strOr(rec[nameKey])}`.trim()
      const bullets = arr(rec.bullets).map((b, j) => `    (${j}) ${strOr(b)}`)
      return [head, ...bullets].join('\n')
    }),
  ].join('\n')
}

serve(async ({ user, supabase, body }): Promise<FixSuggestion> => {
  if (!isRecord(body) || typeof body.resumeId !== 'string' || typeof body.jobId !== 'string') {
    throw new HttpError(400, 'Expected { resumeId: string, jobId: string }')
  }
  const { resumeId, jobId } = body as { resumeId: string; jobId: string }

  // RLS-scoped client: a user can only load their own resume.
  const [resumeRes, jobRes] = await Promise.all([
    supabase.from('resumes').select('*').eq('id', resumeId).maybeSingle(),
    supabase.from('jobs').select('*').eq('id', jobId).maybeSingle(),
  ])
  if (resumeRes.error) throw new HttpError(500, resumeRes.error.message)
  if (jobRes.error) throw new HttpError(500, jobRes.error.message)
  const resume = resumeRes.data
  const job = jobRes.data
  if (!resume) throw new HttpError(404, 'Resume not found')
  if (!job) throw new HttpError(404, 'Job not found')

  const experience = arr(resume.experience) as Section
  const projects = arr(resume.projects) as Section
  const skills = isRecord(resume.skills) ? resume.skills : {}

  const prompt = [
    '=== JOB ===',
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    job.skills?.length ? `Listed skills: ${job.skills.join(', ')}` : '',
    job.requirements?.length ? `Requirements: ${job.requirements.join('; ')}` : '',
    `Description:\n${String(job.description ?? '').slice(0, MAX_JOB_CHARS)}`,
    '',
    '=== RESUME (structured) ===',
    `Technical skills: ${arr(skills.technical).join(', ') || '(none)'}`,
    `Tools: ${arr(skills.tools).join(', ') || '(none)'}`,
    numbered('Experience', experience, 'company', 'title'),
    numbered('Projects', projects, 'name', 'description'),
    '',
    '=== RESUME (raw text, for context) ===',
    String(resume.raw_text ?? '').slice(0, MAX_RESUME_CHARS),
    !experience.length && !projects.length
      ? '\nNOTE: the resume was not parsed into bullets, so return an empty bulletRewrites array.'
      : '',
  ]
    .filter((l) => l !== '')
    .join('\n')

  let out: unknown
  try {
    out = await callLLM({ system: SYSTEM, prompt, jsonSchemaHint: SHAPE })
  } catch (err) {
    if (err instanceof LLMError) throw new HttpError(502, err.message)
    throw err
  }
  if (!isRecord(out)) throw new HttpError(502, 'Model returned an unexpected shape')

  const missingKeywords = arr(out.missingKeywords)
    .filter(isRecord)
    .map((k) => ({
      keyword: strOr(k.keyword).trim(),
      importance: (IMPORTANCE.has(strOr(k.importance)) ? k.importance : 'medium') as
        'high' | 'medium' | 'low',
      tip: strOr(k.tip),
    }))
    .filter((k) => k.keyword)
    .slice(0, 10)

  const sections = { experience, projects }
  const bulletRewrites = arr(out.bulletRewrites)
    .filter(isRecord)
    .flatMap((r) => {
      const section = r.section === 'experience' || r.section === 'projects' ? r.section : null
      if (!section || !Number.isInteger(r.itemIndex) || !Number.isInteger(r.bulletIndex)) return []
      const original = arr(
        (sections[section][r.itemIndex as number] as { bullets?: unknown } | undefined)?.bullets,
      )[r.bulletIndex as number]
      const suggested = strOr(r.suggested).trim()
      // Drop rewrites that point at a bullet that doesn't exist (model miscounted).
      if (typeof original !== 'string' || !suggested || suggested === original) return []
      return [
        {
          section,
          itemIndex: r.itemIndex as number,
          bulletIndex: r.bulletIndex as number,
          original,
          suggested,
          reason: strOr(r.reason),
        },
      ]
    })
    .slice(0, 8)

  const overallNote = strOr(out.overallNote)

  const { data, error } = await supabase
    .from('fix_suggestions')
    .insert({
      user_id: user.id,
      resume_id: resumeId,
      job_id: jobId,
      missing_keywords: missingKeywords,
      bullet_rewrites: bulletRewrites,
      overall_note: overallNote,
    })
    .select('created_at')
    .single()
  if (error) throw new HttpError(500, `Could not save suggestions: ${error.message}`)

  return {
    jobId,
    resumeId,
    createdAt: data.created_at,
    missingKeywords,
    bulletRewrites,
    overallNote,
  }
})
