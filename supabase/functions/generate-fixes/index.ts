// Feature 3: compare one resume with one job and suggest fixes.
//
// Body: {
//   resumeId: string, jobId: string,
//   coverLetter?: boolean,       // also write a cover letter in the same call
//   coverLetterOnly?: boolean,   // only write a cover letter (returns { coverLetter })
//   resume?: ParsedResume,       // used when resumeId is not a stored resume (mock / not yet saved)
//   job?: Job,                   // used when jobId is not a stored job (search-jobs results today)
// }
// Returns FixSuggestion & { id: string | null } — id is the fix_suggestions row, or null when
// the resume or job is not in the database (nothing can be stored without both foreign keys).
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0'
import { HttpError, isRecord, serve } from '../_shared/http.ts'
import { callLLM, LLMError } from '../_shared/llm.ts'
import type { FixSuggestion, Job, ParsedResume } from '../_shared/types.ts'
import {
  buildCoverLetterPrompt,
  buildFixesPrompt,
  coerceJob,
  coerceResume,
  InvalidOutputError,
  isUuid,
  jobFromRow,
  resumeFromRow,
  sanitiseCoverLetter,
  sanitiseFixes,
} from './logic.ts'

interface Loaded<T> {
  value: T
  stored: boolean
}

async function loadResume(
  supabase: SupabaseClient,
  resumeId: string,
  inline: unknown,
): Promise<Loaded<ParsedResume>> {
  if (isUuid(resumeId)) {
    const { data, error } = await supabase
      .from('resumes')
      .select('*')
      .eq('id', resumeId)
      .maybeSingle()
    if (error) throw new HttpError(500, `Could not load resume: ${error.message}`)
    if (data) return { value: resumeFromRow(data), stored: true }
  }
  const resume = coerceResume(inline, resumeId)
  if (!resume) throw new HttpError(404, `Resume ${resumeId} not found (and no inline resume sent)`)
  return { value: resume, stored: false }
}

async function loadJob(
  supabase: SupabaseClient,
  jobId: string,
  inline: unknown,
): Promise<Loaded<Job>> {
  let query = null
  if (isUuid(jobId)) {
    query = supabase.from('jobs').select('*').eq('id', jobId)
  } else if (jobId.includes(':')) {
    // search-jobs currently returns `${source}:${sourceId}` ids; use the stored row if it exists.
    const sep = jobId.indexOf(':')
    query = supabase
      .from('jobs')
      .select('*')
      .eq('source', jobId.slice(0, sep))
      .eq('source_id', jobId.slice(sep + 1))
  }
  if (query) {
    const { data, error } = await query.maybeSingle()
    if (error) throw new HttpError(500, `Could not load job: ${error.message}`)
    if (data) return { value: jobFromRow(data), stored: true }
  }
  const job = coerceJob(inline, jobId)
  if (!job) throw new HttpError(404, `Job ${jobId} not found (and no inline job sent)`)
  return { value: job, stored: false }
}

// Supabase ends requests at 150s; stop the LLM well before that so the user gets a clear error.
const LLM_TIMEOUT_MS = 110_000

async function llm(
  parts: { system: string; prompt: string; jsonSchemaHint: string },
  maxTokens: number,
) {
  try {
    return await callLLM<unknown>({ ...parts, maxTokens, timeoutMs: LLM_TIMEOUT_MS })
  } catch (err) {
    if (err instanceof LLMError) throw new HttpError(502, err.message)
    throw err
  }
}

serve(async ({ user, supabase, body }) => {
  if (!isRecord(body) || typeof body.resumeId !== 'string' || typeof body.jobId !== 'string') {
    throw new HttpError(400, 'Expected { resumeId: string, jobId: string }')
  }

  const [resume, job] = await Promise.all([
    loadResume(supabase, body.resumeId, body.resume),
    loadJob(supabase, body.jobId, body.job),
  ])
  const canStore = resume.stored && job.stored

  // The prompt is built from the parsed sections; without them the model has nothing to work from.
  const r = resume.value
  const parsed = [r.experience, r.projects, r.education, r.skills.technical, r.skills.tools]
  if (parsed.every((section) => !section.length)) {
    throw new HttpError(
      400,
      'This resume has not been parsed. Use "Parse resume" on the Resume page, then pick the parsed one.',
    )
  }

  if (body.coverLetterOnly === true) {
    const raw = await llm(buildCoverLetterPrompt(resume.value, job.value), 4000)
    try {
      return { coverLetter: sanitiseCoverLetter(raw) }
    } catch (err) {
      if (err instanceof InvalidOutputError) throw new HttpError(502, err.message)
      throw err
    }
  }

  // The cover letter is a separate LLM call run in parallel, so asking for it doesn't make the
  // request (much) slower. If only the letter fails, the fixes are still returned without it.
  const [fixesCall, letterCall] = await Promise.allSettled([
    llm(buildFixesPrompt(resume.value, job.value, { coverLetter: false }), 8000),
    body.coverLetter === true
      ? llm(buildCoverLetterPrompt(resume.value, job.value), 4000)
      : Promise.resolve(null),
  ])
  if (fixesCall.status === 'rejected') throw fixesCall.reason

  let content
  try {
    content = sanitiseFixes(fixesCall.value, resume.value, job.value, { coverLetter: false })
  } catch (err) {
    if (err instanceof InvalidOutputError) throw new HttpError(502, err.message)
    throw err
  }
  if (letterCall.status === 'rejected') {
    console.error('cover letter failed:', letterCall.reason)
  } else if (letterCall.value !== null) {
    try {
      content.coverLetter = sanitiseCoverLetter(letterCall.value)
    } catch (err) {
      console.error('cover letter output invalid:', err)
    }
  }

  const suggestion: FixSuggestion & { id: string | null } = {
    id: null,
    jobId: job.value.id,
    resumeId: resume.value.id,
    createdAt: new Date().toISOString(),
    ...content,
  }

  if (canStore) {
    const { data, error } = await supabase
      .from('fix_suggestions')
      .insert({
        user_id: user.id,
        resume_id: suggestion.resumeId,
        job_id: suggestion.jobId,
        missing_keywords: suggestion.missingKeywords,
        bullet_rewrites: suggestion.bulletRewrites,
        overall_note: suggestion.overallNote,
        cover_letter: suggestion.coverLetter ?? null,
      })
      .select('id, created_at')
      .single()
    // The suggestions are still useful if saving fails, so log and return them anyway.
    if (error) console.error('fix_suggestions insert failed:', error.message)
    else {
      suggestion.id = data.id
      suggestion.createdAt = data.created_at
    }
  }

  return suggestion
})
