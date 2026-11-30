// Accepts { rawText, label? }, parses it with the LLM, stores it in `resumes`, returns a ParsedResume.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { HttpError, isRecord, serve } from '../_shared/http.ts'
import { callLLM, LLMError } from '../_shared/llm.ts'
import { normaliseSkills } from '../_shared/skills.ts'
import type { ParsedResume } from '../_shared/types.ts'

const MAX_CHARS = 30_000

type Parsed = Pick<
  ParsedResume,
  'contact' | 'summary' | 'education' | 'skills' | 'experience' | 'projects' | 'certifications'
>

const SYSTEM = `You extract structured data from a resume. Copy facts only from the resume text; never invent anything.
- Omit optional fields you cannot find (do not use null or empty strings for them).
- Dates use "YYYY-MM" (or "YYYY" if no month). Leave endDate out if the role/degree is ongoing.
- "bullets" are one achievement per string, kept close to the original wording.
- skills.technical = languages, frameworks, concepts; skills.tools = software/tools/platforms; skills.soft = soft skills.
- contact.links[].type is one of "linkedin" | "github" | "portfolio" | "other".`

const SHAPE = `{
  "contact": { "name": string, "email": string, "phone"?: string, "location"?: string,
               "links": { "type": "linkedin"|"github"|"portfolio"|"other", "url": string }[] },
  "summary"?: string,
  "education": { "school": string, "degree": string, "startDate"?: string, "endDate"?: string, "gpa"?: string, "highlights": string[] }[],
  "skills": { "technical": string[], "tools": string[], "soft": string[] },
  "experience": { "company": string, "title": string, "location"?: string, "startDate"?: string, "endDate"?: string, "bullets": string[] }[],
  "projects": { "name": string, "description"?: string, "techStack": string[], "bullets": string[], "url"?: string }[],
  "certifications": string[]
}`

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/** Coerces the LLM output into a safe Parsed shape (defaults for anything missing). */
function sanitise(raw: unknown, fallbackEmail: string): Parsed {
  if (!isRecord(raw)) throw new HttpError(502, 'Model returned an unexpected shape')
  const contact = isRecord(raw.contact) ? raw.contact : {}
  const skills = isRecord(raw.skills) ? raw.skills : {}
  const strs = (v: unknown) => arr<unknown>(v).filter((x): x is string => typeof x === 'string')
  const rec = (v: unknown) => arr<unknown>(v).filter(isRecord)

  return {
    contact: {
      name: typeof contact.name === 'string' ? contact.name : '',
      email: typeof contact.email === 'string' && contact.email ? contact.email : fallbackEmail,
      ...(typeof contact.phone === 'string' ? { phone: contact.phone } : {}),
      ...(typeof contact.location === 'string' ? { location: contact.location } : {}),
      links: rec(contact.links) as unknown as Parsed['contact']['links'],
    },
    ...(typeof raw.summary === 'string' ? { summary: raw.summary } : {}),
    education: rec(raw.education).map((e) => ({
      ...e,
      highlights: strs(e.highlights),
    })) as unknown as Parsed['education'],
    skills: {
      technical: normaliseSkills(strs(skills.technical)),
      tools: normaliseSkills(strs(skills.tools)),
      soft: strs(skills.soft),
    },
    experience: rec(raw.experience).map((e) => ({
      ...e,
      bullets: strs(e.bullets),
    })) as unknown as Parsed['experience'],
    projects: rec(raw.projects).map((p) => ({
      ...p,
      techStack: normaliseSkills(strs(p.techStack)),
      bullets: strs(p.bullets),
    })) as unknown as Parsed['projects'],
    certifications: strs(raw.certifications),
  }
}

serve(async ({ user, supabase, body }): Promise<ParsedResume> => {
  if (!isRecord(body) || typeof body.rawText !== 'string' || !body.rawText.trim()) {
    throw new HttpError(400, 'Expected { rawText: string }')
  }
  const rawText = body.rawText.trim()
  if (rawText.length > MAX_CHARS) {
    throw new HttpError(413, `Resume text is too long (max ${MAX_CHARS} characters)`)
  }
  const label =
    typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Base resume'

  let parsed: Parsed
  try {
    const out = await callLLM({ system: SYSTEM, prompt: rawText, jsonSchemaHint: SHAPE })
    parsed = sanitise(out, user.email ?? '')
  } catch (err) {
    if (err instanceof LLMError) throw new HttpError(502, err.message)
    throw err
  }

  const { data, error } = await supabase
    .from('resumes')
    .insert({
      user_id: user.id,
      label,
      raw_text: rawText,
      contact: parsed.contact,
      summary: parsed.summary ?? null,
      education: parsed.education,
      skills: parsed.skills,
      experience: parsed.experience,
      projects: parsed.projects,
      certifications: parsed.certifications,
    })
    .select()
    .single()
  if (error) throw new HttpError(500, `Could not save resume: ${error.message}`)

  return {
    id: data.id,
    userId: data.user_id,
    label: data.label,
    baseResumeId: data.base_resume_id,
    createdAt: data.created_at,
    rawText: data.raw_text,
    ...parsed,
  }
})
