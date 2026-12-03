// Accepts a SearchQuery and returns Job[] aggregated from all sources.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { HttpError, isRecord, serve } from '../_shared/http.ts'
import type { Job, SearchQuery } from '../_shared/types.ts'
import { searchMyCareersFuture } from './adapters/mycareersfuture.ts'
import { searchAdzuna } from './adapters/adzuna.ts'

function parseQuery(body: unknown): SearchQuery {
  if (!isRecord(body) || !Array.isArray(body.keywords)) {
    throw new HttpError(400, 'Expected a SearchQuery: { keywords: string[], ... }')
  }
  const keywords = body.keywords.filter((k): k is string => typeof k === 'string' && !!k.trim())
  if (keywords.length === 0) throw new HttpError(400, 'keywords must contain at least one string')
  return { ...(body as unknown as SearchQuery), keywords }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Dedupe by `${source}:${sourceId}`, then across sources by normalised title + company. */
function dedupe(jobs: Job[]): Job[] {
  const seen = new Set<string>()
  return jobs.filter((job) => {
    const keys = [`${job.source}:${job.sourceId}`, `${norm(job.title)}|${norm(job.company)}`]
    if (keys.some((k) => seen.has(k))) return false
    keys.forEach((k) => seen.add(k))
    return true
  })
}

serve(async ({ body }): Promise<Job[]> => {
  const query = parseQuery(body)

  const results = await Promise.allSettled([searchMyCareersFuture(query), searchAdzuna(query)])
  const jobs: Job[] = []
  for (const r of results) {
    if (r.status === 'fulfilled') jobs.push(...r.value)
    else console.error('job source failed:', r.reason)
  }

  // Nothing found AND a source failed: say so, rather than claiming there are no jobs.
  if (!jobs.length && results.some((r) => r.status === 'rejected')) {
    throw new HttpError(502, 'The job site did not respond properly. Please search again.')
  }

  // Only drop jobs whose type/remote is known and different; "unknown" is kept.
  const filtered = jobs.filter(
    (j) =>
      (!query.type || j.type === 'unknown' || j.type === query.type) &&
      (!query.remote || j.remote === 'unknown' || j.remote === query.remote),
  )

  const unique = dedupe(filtered)
  if (unique.length === 0) return []

  // Persist to `jobs` with the service role (clients can only read this table) so each job
  // gets a stable DB uuid, which applications and fixes reference.
  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )
  const { data, error } = await admin
    .from('jobs')
    .upsert(unique.map(toRow), { onConflict: 'source,source_id' })
    .select('id,source,source_id')
  if (error) throw new HttpError(500, `Could not save jobs: ${error.message}`)

  const ids = new Map(data.map((r) => [`${r.source}:${r.source_id}`, r.id as string]))
  // TODO: rank by match against query.fromResumeId (feature 2).
  return unique.map((j) => ({ ...j, id: ids.get(`${j.source}:${j.sourceId}`) ?? j.id }))
})

function toRow(j: Job) {
  return {
    source: j.source,
    source_id: j.sourceId,
    title: j.title,
    company: j.company,
    location: j.location,
    remote: j.remote,
    type: j.type,
    description: j.description,
    requirements: j.requirements ?? null,
    skills: j.skills,
    categories: j.categories ?? null,
    duration_months: j.durationMonths ?? null,
    salary: j.salary ?? null,
    min_years_experience: j.minYearsExperience ?? null,
    vacancies: j.vacancies ?? null,
    company_uen: j.companyUen ?? null,
    posted_at: j.postedAt ?? null,
    expires_at: j.expiresAt ?? null,
    apply_url: j.applyUrl,
    raw: j.raw ?? null,
  }
}
