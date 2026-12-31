// Database access for the resume builder. Queries run as the signed-in user, so RLS limits
// every read and write to their own rows.
import { supabase } from '@/lib/supabase'
import type { ParsedResume } from '@/types/schemas'
import { resumeFromRow, resumeToRow } from '@/features/fixes/data'

export type ResumeContent = Omit<ParsedResume, 'id' | 'createdAt' | 'userId'>

export async function getResume(id: string): Promise<ParsedResume & { updatedAt: string }> {
  const { data, error } = await supabase.from('resumes').select('*').eq('id', id).single()
  if (error) throw error
  return { ...resumeFromRow(data), updatedAt: data.updated_at as string }
}

async function currentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) throw new Error('You are signed out. Sign in again to save.')
  return data.user.id
}

/** Inserts a new resume row. Pass `baseResumeId: null` to store it as a base resume. */
export async function createResume(content: ResumeContent): Promise<ParsedResume> {
  const row = resumeToRow({ ...content, userId: await currentUserId() })
  const { data, error } = await supabase.from('resumes').insert(row).select('*').single()
  if (error) throw error
  return resumeFromRow(data)
}

/** Overwrites an existing resume's content (the owner and created date stay as they are). */
export async function updateResume(id: string, content: ResumeContent): Promise<ParsedResume> {
  const { user_id: _owner, ...row } = resumeToRow({ ...content, userId: '' })
  const { data, error } = await supabase
    .from('resumes')
    .update(row)
    .eq('id', id)
    .select('*')
    .single()
  if (error) throw error
  return resumeFromRow(data)
}

// ---------- deleting ----------

export interface DeleteImpact {
  /** Applications that send this resume. The database refuses the delete while any exist. */
  applications: { id: string; status: string; jobTitle: string; company: string }[]
  /** Saved match scores and fix suggestions, removed together with the resume. */
  matches: number
  fixSuggestions: number
  /** Tailored copies made from this resume. They are kept and become base resumes. */
  tailoredCopies: { id: string; label: string }[]
}

/** What deleting this resume would affect, so the user can decide before confirming. */
export async function getDeleteImpact(id: string): Promise<DeleteImpact> {
  const [apps, matches, fixes, copies] = await Promise.all([
    supabase.from('applications').select('id, status, jobs(title, company)').eq('resume_id', id),
    supabase.from('matches').select('id', { count: 'exact', head: true }).eq('resume_id', id),
    supabase
      .from('fix_suggestions')
      .select('id', { count: 'exact', head: true })
      .eq('resume_id', id),
    supabase.from('resumes').select('id, label').eq('base_resume_id', id),
  ])
  for (const r of [apps, matches, fixes, copies]) if (r.error) throw r.error
  return {
    applications: (apps.data ?? []).map((a) => {
      const job = (Array.isArray(a.jobs) ? a.jobs[0] : a.jobs) as {
        title?: string
        company?: string
      } | null
      return {
        id: a.id as string,
        status: a.status as string,
        jobTitle: job?.title ?? 'Unknown job',
        company: job?.company ?? '',
      }
    }),
    matches: matches.count ?? 0,
    fixSuggestions: fixes.count ?? 0,
    tailoredCopies: (copies.data ?? []) as { id: string; label: string }[],
  }
}

/**
 * Deletes a resume, its uploaded file (if any) and the browser-only data kept for it
 * (layout style, builder draft). Matches and fix suggestions go with it (on delete cascade).
 */
export async function deleteResume(id: string): Promise<void> {
  const { data: row, error: readError } = await supabase
    .from('resumes')
    .select('file_path')
    .eq('id', id)
    .maybeSingle()
  if (readError) throw readError
  if (!row) return // already gone

  const { error } = await supabase.from('resumes').delete().eq('id', id)
  if (error) {
    // 23503 = foreign key violation: an application still uses this resume.
    if (error.code === '23503')
      throw new Error('This resume is attached to an application. Remove it from there first.')
    throw error
  }

  // Best effort: the row is gone either way, and the file is private to this user.
  if (row.file_path) await supabase.storage.from('resumes').remove([row.file_path as string])
  try {
    localStorage.removeItem(`dossier:resume-style:${id}`)
    localStorage.removeItem(`dossier:resume-builder:${id}`)
  } catch {
    // Storage unavailable (private mode): nothing to clean up.
  }
}
