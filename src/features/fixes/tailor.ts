// Pure helpers for feature 3: build a tailored resume copy, render it as text, and
// summarise missing keywords across all jobs.
import type { FixSuggestion, Job, ParsedResume } from '@/types/schemas'
import type { JobGapEntry } from './data'

type BulletRewrite = FixSuggestion['bulletRewrites'][number]
type Importance = FixSuggestion['missingKeywords'][number]['importance']

/** Stable key for one rewrite, used to track which ones the user accepted. */
export const rewriteKey = (r: Pick<BulletRewrite, 'section' | 'itemIndex' | 'bulletIndex'>) =>
  `${r.section}:${r.itemIndex}:${r.bulletIndex}`

/**
 * Returns a new resume (labelled for this job, linked to its base) with the accepted bullets
 * replaced. A rewrite is skipped if the bullet no longer matches its `original` text.
 */
export function applyRewrites(
  base: ParsedResume,
  job: Pick<Job, 'title' | 'company'>,
  rewrites: BulletRewrite[],
): { resume: ParsedResume; applied: number } {
  // JSON clone rather than structuredClone: `base` is often a Vue reactive proxy.
  const resume: ParsedResume = JSON.parse(JSON.stringify(base))
  let applied = 0
  for (const r of rewrites) {
    const items = r.section === 'experience' ? resume.experience : resume.projects
    const bullets = items[r.itemIndex]?.bullets
    if (bullets?.[r.bulletIndex]?.trim() === r.original.trim()) {
      bullets[r.bulletIndex] = r.suggested
      applied++
    }
  }
  resume.label = `Tailored - ${job.company ? `${job.company} ` : ''}${job.title}`
  resume.baseResumeId = base.baseResumeId ?? base.id
  return { resume, applied }
}

const range = (start?: string, end?: string) =>
  start || end ? ` | ${start ?? ''} – ${end ?? 'Present'}` : ''

/** Plain-text resume for copying into an application form or a document. */
export function resumeToText(r: ParsedResume): string {
  const out: string[] = []
  const c = r.contact
  out.push(c.name || 'Your Name')
  out.push([c.email, c.phone, c.location, ...c.links.map((l) => l.url)].filter(Boolean).join(' | '))
  if (r.summary) out.push('', r.summary)

  if (r.education.length) {
    out.push('', 'EDUCATION')
    for (const e of r.education) {
      out.push(
        `${e.school} — ${e.degree}${range(e.startDate, e.endDate)}${e.gpa ? ` | GPA ${e.gpa}` : ''}`,
      )
      for (const h of e.highlights) out.push(`• ${h}`)
    }
  }
  if (r.experience.length) {
    out.push('', 'EXPERIENCE')
    for (const e of r.experience) {
      out.push(`${e.title}, ${e.company}${range(e.startDate, e.endDate)}`)
      for (const b of e.bullets) out.push(`• ${b}`)
    }
  }
  if (r.projects.length) {
    out.push('', 'PROJECTS')
    for (const p of r.projects) {
      out.push(`${p.name}${p.techStack.length ? ` (${p.techStack.join(', ')})` : ''}`)
      for (const b of p.bullets) out.push(`• ${b}`)
    }
  }
  const skills = [...r.skills.technical, ...r.skills.tools]
  if (skills.length) out.push('', 'SKILLS', skills.join(', '))
  if (r.certifications.length) out.push('', 'CERTIFICATIONS', r.certifications.join(', '))
  return out.join('\n')
}

export interface GapSummaryRow {
  keyword: string
  jobCount: number
  share: number // 0-1 of all jobs considered
  topImportance: Importance
  jobs: { jobId: string; label: string }[]
}

const RANK: Record<Importance, number> = { high: 0, medium: 1, low: 2 }

/** "You're missing X for N of M jobs", most common gaps first. */
export function summariseGaps(entries: JobGapEntry[]): {
  totalJobs: number
  rows: GapSummaryRow[]
} {
  const rows = new Map<string, GapSummaryRow>()
  for (const entry of entries) {
    const label = entry.company ? `${entry.jobTitle} — ${entry.company}` : entry.jobTitle
    for (const [keyword, importance] of entry.missing) {
      const row = rows.get(keyword) ?? {
        keyword,
        jobCount: 0,
        share: 0,
        topImportance: importance,
        jobs: [],
      }
      row.jobCount++
      row.jobs.push({ jobId: entry.jobId, label })
      if (RANK[importance] < RANK[row.topImportance]) row.topImportance = importance
      rows.set(keyword, row)
    }
  }
  const totalJobs = entries.length
  const sorted = [...rows.values()]
    .map((r) => ({ ...r, share: totalJobs ? r.jobCount / totalJobs : 0 }))
    .sort(
      (a, b) =>
        b.jobCount - a.jobCount ||
        RANK[a.topImportance] - RANK[b.topImportance] ||
        a.keyword.localeCompare(b.keyword),
    )
  return { totalJobs, rows: sorted }
}
