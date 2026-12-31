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
