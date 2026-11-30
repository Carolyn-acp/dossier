// Feature 4 state: the user's applications.
//
// An application is stored in the `applications` table when its job and resume are database
// rows. Until Person A stores search results (Job.id is still `${source}:${sourceId}`), the
// foreign keys can't be satisfied, so those applications are kept in localStorage instead and
// shown as "On this device only". Both kinds follow the same status rules (./status.ts).
//
// Person A: to add a "Save" button on a job, call `useApplicationsStore().create({ job, resume })`.
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
import type { Application, Job, ParsedResume } from '@/types/schemas'
import { isUuid, jobFromRow, resumeFromRow } from '@/features/fixes/data'
import type { Prepared } from './status'

export interface AppEntry {
  app: Application
  job: Job
  /** The resume version being sent (null if it was deleted). */
  resume: ParsedResume | null
  /** true = kept in this browser only, because the job or resume isn't in the database. */
  local: boolean
}

type Row = Record<string, unknown>

function appFromRow(r: Row): Application {
  return {
    id: r.id as string,
    userId: r.user_id as string,
    jobId: r.job_id as string,
    resumeId: r.resume_id as string,
    status: r.status as Application['status'],
    prepared: (r.prepared as Prepared | null) ?? undefined,
    reviewedAt: (r.reviewed_at as string | null) ?? undefined,
    submittedAt: (r.submitted_at as string | null) ?? undefined,
    notes: (r.notes as string | null) ?? undefined,
    updatedAt: r.updated_at as string,
  }
}

function entryFromRow(r: Row): AppEntry {
  return {
    app: appFromRow(r),
    job: jobFromRow(r.jobs as Row),
    resume: r.resumes ? resumeFromRow(r.resumes as Row) : null,
    local: false,
  }
}

const SELECT = '*, jobs(*), resumes(*)'

export const useApplicationsStore = defineStore('applications', () => {
  const entries = ref<AppEntry[]>([])
  const loaded = ref(false)
  const loadError = ref('')

  const userId = () => useAuthStore().user?.id ?? 'anonymous'
  const localKey = () => `dossier.applications.${userId()}`

  function readLocal(): AppEntry[] {
    try {
      return JSON.parse(localStorage.getItem(localKey()) ?? '[]') as AppEntry[]
    } catch {
      return []
    }
  }

  function writeLocal() {
    localStorage.setItem(localKey(), JSON.stringify(entries.value.filter((e) => e.local)))
  }

  function sortEntries() {
    entries.value.sort((a, b) => b.app.updatedAt.localeCompare(a.app.updatedAt))
  }

  async function load(force = false) {
    if (loaded.value && !force) return
    loadError.value = ''
    let stored: AppEntry[] = []
    const { data, error } = await supabase
      .from('applications')
      .select(SELECT)
      .order('updated_at', { ascending: false })
    if (error) loadError.value = error.message
    else stored = data.map(entryFromRow)
    entries.value = [...stored, ...readLocal()]
    sortEntries()
    loaded.value = true
  }

  const get = (id: string) => entries.value.find((e) => e.app.id === id)

  /** The newest application for a job, to avoid creating duplicates. */
  const findByJob = (jobId: string) => entries.value.find((e) => e.job.id === jobId)

  async function create(input: { job: Job; resume: ParsedResume; prepared?: Prepared }) {
    await load()
    const now = new Date().toISOString()
    const status: Application['status'] = input.prepared ? 'prepared' : 'saved'

    if (isUuid(input.job.id) && isUuid(input.resume.id)) {
      const { data, error } = await supabase
        .from('applications')
        .insert({
          user_id: userId(),
          job_id: input.job.id,
          resume_id: input.resume.id,
          status,
          prepared: input.prepared ?? null,
        })
        .select(SELECT)
        .single()
      if (error) throw error
      const entry = entryFromRow(data)
      entries.value.unshift(entry)
      return entry
    }

    const entry: AppEntry = {
      app: {
        id: `local-${crypto.randomUUID()}`,
        userId: userId(),
        jobId: input.job.id,
        resumeId: input.resume.id,
        status,
        prepared: input.prepared,
        updatedAt: now,
      },
      job: input.job,
      resume: input.resume,
      local: true,
    }
    entries.value.unshift(entry)
    writeLocal()
    return entry
  }

  /** Persists a new version of the application (built with the functions in ./status.ts). */
  async function update(id: string, next: Application, resume?: ParsedResume | null) {
    const entry = get(id)
    if (!entry) throw new Error('Application not found')

    if (entry.local) {
      entry.app = next
      if (resume !== undefined) entry.resume = resume
      writeLocal()
    } else {
      const { data, error } = await supabase
        .from('applications')
        .update({
          resume_id: next.resumeId,
          status: next.status,
          prepared: next.prepared ?? null,
          reviewed_at: next.reviewedAt ?? null,
          submitted_at: next.submittedAt ?? null,
          notes: next.notes ?? null,
        })
        .eq('id', id)
        .select(SELECT)
        .single()
      if (error) throw error
      Object.assign(entry, entryFromRow(data))
    }
    sortEntries()
    return entry
  }

  async function remove(id: string) {
    const entry = get(id)
    if (!entry) return
    if (!entry.local) {
      const { error } = await supabase.from('applications').delete().eq('id', id)
      if (error) throw error
    }
    entries.value = entries.value.filter((e) => e.app.id !== id)
    if (entry.local) writeLocal()
  }

  return { entries, loaded, loadError, load, get, findByJob, create, update, remove }
})
