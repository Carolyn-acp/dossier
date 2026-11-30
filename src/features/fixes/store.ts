// In-memory state for feature 3.
//
// Person A: before linking to /jobs/:jobId/fixes, call `useFixesStore().rememberJob(job)` so the
// Fixes page has the job even while search-jobs results are not stored in the database.
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Job } from '@/types/schemas'
import type { GeneratedFixes } from '@/lib/api'
import type { JobGapEntry } from './data'

export const useFixesStore = defineStore('fixes', () => {
  const jobs = ref(new Map<string, Job>())
  /** Results generated this session, keyed by `${resumeId}|${jobId}`. Covers unsaved (mock) runs. */
  const results = ref(new Map<string, { job: Job; fixes: GeneratedFixes }>())

  function rememberJob(job: Job) {
    jobs.value.set(job.id, job)
  }

  function getJob(jobId: string): Job | undefined {
    return jobs.value.get(jobId)
  }

  const key = (resumeId: string, jobId: string) => `${resumeId}|${jobId}`

  function getResult(resumeId: string, jobId: string): GeneratedFixes | undefined {
    return results.value.get(key(resumeId, jobId))?.fixes
  }

  function setResult(job: Job, fixes: GeneratedFixes) {
    results.value.set(key(fixes.resumeId, fixes.jobId), { job, fixes })
  }

  /** Session results as summary entries (latest per job). */
  function sessionGaps(): JobGapEntry[] {
    const byJob = new Map<string, JobGapEntry>()
    for (const { job, fixes } of results.value.values()) {
      const missing = new Map(
        fixes.missingKeywords.map((k) => [k.keyword.trim().toLowerCase(), k.importance] as const),
      )
      byJob.set(job.id, { jobId: job.id, jobTitle: job.title, company: job.company, missing })
    }
    return [...byJob.values()]
  }

  return { rememberJob, getJob, getResult, setResult, sessionGaps }
})
