// Database access for feature 3 (fix suggestions). Queries run as the signed-in user, so RLS
// limits every read and write to their own rows.
import { supabase } from '@/lib/supabase'
import type { FixSuggestion, Job, ParsedResume } from '@/types/schemas'
import type { GeneratedFixes } from '@/lib/api'

type Row = Record<string, unknown>

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (s: string) => UUID_RE.test(s)

// ---------- row mappers (snake_case columns -> shared camelCase types) ----------

export function resumeFromRow(r: Row): ParsedResume {
  return {
    id: r.id as string,
    userId: r.user_id as string,
    label: r.label as string,
    baseResumeId: (r.base_resume_id as string | null) ?? null,
    createdAt: r.created_at as string,
    rawText: (r.raw_text as string) ?? '',
    contact: r.contact as ParsedResume['contact'],
    summary: (r.summary as string | null) ?? undefined,
    education: (r.education as ParsedResume['education']) ?? [],
    skills: r.skills as ParsedResume['skills'],
    experience: (r.experience as ParsedResume['experience']) ?? [],
    projects: (r.projects as ParsedResume['projects']) ?? [],
    certifications: (r.certifications as string[]) ?? [],
  }
}

export function resumeToRow(resume: Omit<ParsedResume, 'id' | 'createdAt'>): Row {
  return {
    user_id: resume.userId,
    label: resume.label,
    base_resume_id: resume.baseResumeId,
    raw_text: resume.rawText,
    contact: resume.contact,
    summary: resume.summary ?? null,
    education: resume.education,
    skills: resume.skills,
    experience: resume.experience,
    projects: resume.projects,
    certifications: resume.certifications,
  }
}

export function jobFromRow(r: Row): Job {
  return {
    id: r.id as string,
    source: r.source as string,
    sourceId: r.source_id as string,
    title: r.title as string,
    company: r.company as string,
    location: r.location as string,
    remote: r.remote as Job['remote'],
    type: r.type as Job['type'],
    description: r.description as string,
    requirements: (r.requirements as string[] | null) ?? undefined,
    skills: (r.skills as string[]) ?? [],
    categories: (r.categories as string[] | null) ?? undefined,
    durationMonths: (r.duration_months as number | null) ?? undefined,
    salary: (r.salary as Job['salary'] | null) ?? undefined,
    postedAt: (r.posted_at as string | null) ?? undefined,
    expiresAt: (r.expires_at as string | null) ?? undefined,
    applyUrl: r.apply_url as string,
  }
}

function fixFromRow(r: Row): GeneratedFixes {
  return {
    id: r.id as string,
    jobId: r.job_id as string,
    resumeId: r.resume_id as string,
    createdAt: r.created_at as string,
    missingKeywords: (r.missing_keywords as FixSuggestion['missingKeywords']) ?? [],
    bulletRewrites: (r.bullet_rewrites as FixSuggestion['bulletRewrites']) ?? [],
    overallNote: (r.overall_note as string) ?? '',
    tailoredResumeId: (r.tailored_resume_id as string | null) ?? undefined,
    coverLetter: (r.cover_letter as string | null) ?? undefined,
  }
}

// ---------- queries ----------

export async function listResumes(): Promise<ParsedResume[]> {
  const { data, error } = await supabase
    .from('resumes')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.map(resumeFromRow)
}

/** A stored job by uuid or by the temporary `${source}:${sourceId}` id. Null if not stored. */
export async function getStoredJob(jobId: string): Promise<Job | null> {
  let query = supabase.from('jobs').select('*')
  if (isUuid(jobId)) query = query.eq('id', jobId)
  else if (jobId.includes(':')) {
    const sep = jobId.indexOf(':')
    query = query.eq('source', jobId.slice(0, sep)).eq('source_id', jobId.slice(sep + 1))
  } else return null
  const { data, error } = await query.maybeSingle()
  if (error) throw error
  return data ? jobFromRow(data) : null
}

/** The newest saved suggestion for this resume + job, so we don't call the LLM again. */
export async function latestFixes(resumeId: string, jobId: string): Promise<GeneratedFixes | null> {
  if (!isUuid(resumeId) || !isUuid(jobId)) return null
  const { data, error } = await supabase
    .from('fix_suggestions')
    .select('*')
    .eq('resume_id', resumeId)
    .eq('job_id', jobId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data ? fixFromRow(data) : null
}

export async function saveCoverLetter(fixId: string, coverLetter: string) {
  const { error } = await supabase
    .from('fix_suggestions')
    .update({ cover_letter: coverLetter })
    .eq('id', fixId)
  if (error) throw error
}

/** Stores a tailored copy of a resume and links it to the suggestion it came from. */
export async function saveTailoredResume(
  tailored: ParsedResume,
  fixId: string | null,
): Promise<ParsedResume> {
  const { data, error } = await supabase
    .from('resumes')
    .insert(resumeToRow(tailored))
    .select('*')
    .single()
  if (error) throw error
  const saved = resumeFromRow(data)
  if (fixId) {
    const { error: linkError } = await supabase
      .from('fix_suggestions')
      .update({ tailored_resume_id: saved.id })
      .eq('id', fixId)
    if (linkError) throw linkError
  }
  return saved
}

export interface JobGapEntry {
  jobId: string
  jobTitle: string
  company: string
  /** Lower-cased keyword -> importance ("medium" when it only came from match results). */
  missing: Map<string, FixSuggestion['missingKeywords'][number]['importance']>
}

/**
 * One entry per job the user has looked at: the latest fix suggestion's missing keywords,
 * or the ranking's missing skills (matches table) when no suggestion exists yet.
 */
export async function listJobGaps(): Promise<JobGapEntry[]> {
  const [fixes, matches] = await Promise.all([
    supabase
      .from('fix_suggestions')
      .select('job_id, missing_keywords, created_at, jobs(title, company)')
      .order('created_at', { ascending: false }),
    supabase.from('matches').select('job_id, missing_skills, jobs(title, company)'),
  ])
  if (fixes.error) throw fixes.error
  if (matches.error) throw matches.error

  const byJob = new Map<string, JobGapEntry>()
  const jobInfo = (j: unknown) => {
    const job = (Array.isArray(j) ? j[0] : j) as { title?: string; company?: string } | null
    return { jobTitle: job?.title ?? 'Unknown job', company: job?.company ?? '' }
  }

  for (const f of fixes.data) {
    if (byJob.has(f.job_id)) continue // rows are newest first; keep the latest per job
    const missing = new Map()
    for (const k of (f.missing_keywords as FixSuggestion['missingKeywords']) ?? []) {
      missing.set(k.keyword.trim().toLowerCase(), k.importance)
    }
    byJob.set(f.job_id, { jobId: f.job_id, ...jobInfo(f.jobs), missing })
  }
  for (const m of matches.data) {
    if (byJob.has(m.job_id)) continue
    const missing = new Map()
    for (const s of (m.missing_skills as string[]) ?? [])
      missing.set(s.trim().toLowerCase(), 'medium')
    byJob.set(m.job_id, { jobId: m.job_id, ...jobInfo(m.jobs), missing })
  }
  return [...byJob.values()]
}

/** Readable message for Error instances and Supabase's plain-object errors ({ message }). */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) return String(err.message)
  return String(err)
}
