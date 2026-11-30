// Typed wrappers around our Supabase Edge Functions.
// supabase.functions.invoke automatically attaches the signed-in user's JWT.
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { FixSuggestion, Job, ParsedResume, SearchQuery } from '@/types/schemas'

async function invoke<TResponse>(name: string, body: Record<string, unknown>): Promise<TResponse> {
  const { data, error } = await supabase.functions.invoke<TResponse>(name, { body })
  if (error) {
    // Surface the function's own { error } message instead of "non-2xx status code".
    if (error instanceof FunctionsHttpError) {
      const payload = await (error.context as Response).json().catch(() => null)
      if (payload && typeof payload.error === 'string') throw new Error(payload.error)
    }
    throw error
  }
  if (data === null) throw new Error(`Edge function "${name}" returned no data`)
  return data
}

export function parseResume(rawText: string, label?: string): Promise<ParsedResume> {
  return invoke<ParsedResume>('parse-resume', { rawText, label })
}

export function searchJobs(query: SearchQuery): Promise<Job[]> {
  return invoke<Job[]>('search-jobs', { ...query })
}

/** FixSuggestion plus its fix_suggestions row id (null when it could not be stored). */
export type GeneratedFixes = FixSuggestion & { id: string | null }

export interface GenerateFixesOptions {
  /** Also write a cover letter in the same LLM call. */
  coverLetter?: boolean
  /** Sent inline when the resume / job is not in the database yet (mock data, search results). */
  resume?: ParsedResume
  job?: Job
}

export function generateFixes(
  resumeId: string,
  jobId: string,
  opts: GenerateFixesOptions = {},
): Promise<GeneratedFixes> {
  return invoke<GeneratedFixes>('generate-fixes', { resumeId, jobId, ...opts })
}

export function generateCoverLetter(
  resumeId: string,
  jobId: string,
  opts: Pick<GenerateFixesOptions, 'resume' | 'job'> = {},
): Promise<{ coverLetter: string }> {
  return invoke('generate-fixes', { resumeId, jobId, coverLetterOnly: true, ...opts })
}

/** End-to-end smoke test: returns hardcoded JSON from the call-llm function. */
export function pingLLM(): Promise<unknown> {
  return invoke<unknown>('call-llm', { test: true })
}
