// Pure helpers for the resume builder: blank entries, clean-up before saving, and a
// completeness checklist. No Vue or Supabase imports, so it runs under `node --test`.
import type { ParsedResume } from '../../../types/schemas.ts'
import { normaliseSkills } from '../../../../supabase/functions/_shared/skills.ts'

export type Draft = Omit<ParsedResume, 'id' | 'createdAt' | 'userId'>
export type Education = ParsedResume['education'][number]
export type Experience = ParsedResume['experience'][number]
export type Project = ParsedResume['projects'][number]
export type ContactLink = ParsedResume['contact']['links'][number]

export const emptyEducation = (): Education => ({ school: '', degree: '', highlights: [] })
export const emptyExperience = (): Experience => ({ company: '', title: '', bullets: [''] })
export const emptyProject = (): Project => ({ name: '', techStack: [], bullets: [''] })
export const emptyLink = (): ContactLink => ({ type: 'linkedin', url: '' })

export function emptyDraft(email = ''): Draft {
  return {
    label: 'Base resume',
    baseResumeId: null,
    rawText: '',
    contact: { name: '', email, links: [] },
    summary: '',
    education: [emptyEducation()],
    skills: { technical: [], tools: [], soft: [] },
    experience: [emptyExperience()],
    projects: [],
    certifications: [],
  }
}

/** Editable copy of a stored resume (JSON clone: the source is often a Vue proxy). */
export function draftFrom(r: Draft): Draft {
  const d: Draft = JSON.parse(
    JSON.stringify({
      label: r.label,
      baseResumeId: r.baseResumeId,
      rawText: r.rawText,
      contact: r.contact,
      summary: r.summary ?? '',
      education: r.education,
      skills: r.skills,
      experience: r.experience,
      projects: r.projects,
      certifications: r.certifications,
    }),
  )
  d.contact.links ??= []
  d.skills ??= { technical: [], tools: [], soft: [] }
  return d
}

// ---------- clean-up before saving ----------

const t = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const opt = (s: string | undefined) => t(s) || undefined
const lines = (xs: string[]) => xs.map(t).filter(Boolean)
const dedupe = (xs: string[]) => {
  const seen = new Set<string>()
  return xs.filter((x) => !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
}

/**
 * Trims every field, drops blank bullets and entries that were never filled in, and
 * normalises technical skills, tools and tech stacks the same way the parser does, so
 * job matching treats built and uploaded resumes alike. Optional fields left blank are
 * removed; a blank end date means "Present".
 */
export function cleanDraft(d: Draft): Draft {
  const c = d.contact
  return {
    label: t(d.label) || 'Base resume',
    baseResumeId: d.baseResumeId,
    rawText: d.rawText,
    contact: {
      name: t(c.name),
      email: t(c.email),
      phone: opt(c.phone),
      location: opt(c.location),
      links: c.links.map((l) => ({ type: l.type, url: t(l.url) })).filter((l) => l.url),
    },
    summary: opt(d.summary),
    education: d.education
      .map((e) => ({
        school: t(e.school),
        degree: t(e.degree),
        startDate: opt(e.startDate),
        endDate: opt(e.endDate),
        gpa: opt(e.gpa),
        highlights: lines(e.highlights),
      }))
      .filter((e) => e.school || e.degree),
    skills: {
      technical: normaliseSkills(d.skills.technical),
      tools: normaliseSkills(d.skills.tools),
      soft: dedupe(lines(d.skills.soft)),
    },
    experience: d.experience
      .map((e) => ({
        company: t(e.company),
        title: t(e.title),
        location: opt(e.location),
        startDate: opt(e.startDate),
        endDate: opt(e.endDate),
        bullets: lines(e.bullets),
      }))
      .filter((e) => e.company || e.title),
    projects: d.projects
      .map((p) => ({
        name: t(p.name),
        description: opt(p.description),
        techStack: normaliseSkills(p.techStack),
        bullets: lines(p.bullets),
        url: opt(p.url),
      }))
      .filter((p) => p.name),
    certifications: dedupe(lines(d.certifications)),
  }
}

// ---------- validation and checklist ----------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const HAS_NUMBER = /\d/

/** Problems that block saving. Empty when the draft can be saved. */
export function blockingErrors(d: Draft): string[] {
  const errors: string[] = []
  if (!t(d.contact.name)) errors.push('Add your full name.')
  if (!t(d.contact.email)) errors.push('Add an email address.')
  else if (!EMAIL_RE.test(t(d.contact.email))) errors.push('The email address looks incomplete.')
  for (const [i, e] of d.education.entries()) {
    if ((t(e.school) || t(e.degree)) && !(t(e.school) && t(e.degree)))
      errors.push(`Education ${i + 1}: add both the school and the qualification.`)
  }
  for (const [i, e] of d.experience.entries()) {
    if ((t(e.company) || t(e.title)) && !(t(e.company) && t(e.title)))
      errors.push(`Experience ${i + 1}: add both the role and the organisation.`)
  }
  for (const [i, p] of d.projects.entries()) {
    if (!t(p.name) && (lines(p.bullets).length || t(p.description)))
      errors.push(`Project ${i + 1}: give the project a name.`)
  }
  return errors
}

export interface CheckItem {
  id: string
  label: string
  done: boolean
  hint: string
}

/** A gentle checklist for a strong resume; nothing here blocks saving. */
export function checklist(d: Draft): CheckItem[] {
  const c = cleanDraft(d)
  const bullets = [
    ...c.experience.flatMap((e) => e.bullets),
    ...c.projects.flatMap((p) => p.bullets),
  ]
  const quantified = bullets.filter((b) => HAS_NUMBER.test(b)).length
  const skillCount = c.skills.technical.length + c.skills.tools.length
  const datesMissing = [...c.education, ...c.experience].some((e) => !e.startDate)
  return [
    {
      id: 'contact',
      label: 'Contact details',
      done: !!(c.contact.name && c.contact.email && c.contact.phone),
      hint: 'Name, email and phone number.',
    },
    {
      id: 'links',
      label: 'A professional link',
      done: c.contact.links.length > 0,
      hint: 'LinkedIn, GitHub or a portfolio.',
    },
    {
      id: 'summary',
      label: 'Short summary',
      done: !!c.summary && c.summary.length >= 80 && c.summary.length <= 600,
      hint: '2–3 sentences on who you are and what role you want.',
    },
    {
      id: 'education',
      label: 'Education',
      done: c.education.length > 0,
      hint: 'At least one school or qualification.',
    },
    {
      id: 'experience',
      label: 'Experience or projects',
      done: c.experience.length + c.projects.length > 0 && bullets.length >= 3,
      hint: 'At least 3 bullet points across your roles and projects.',
    },
    {
      id: 'metrics',
      label: 'Numbers in your bullets',
      done: bullets.length > 0 && quantified / bullets.length >= 0.5,
      hint: 'Half your bullets show impact with a number (%, users, hours saved).',
    },
    {
      id: 'skills',
      label: 'Skills',
      done: skillCount >= 5,
      hint: 'At least 5 technical skills or tools, so job matching works well.',
    },
    {
      id: 'dates',
      label: 'Dates',
      done: c.education.length + c.experience.length > 0 && !datesMissing,
      hint: 'A start date on every education and experience entry.',
    },
  ]
}

/** Moves item `i` by `delta` places in place (no-op at the ends). */
export function move<T>(list: T[], i: number, delta: -1 | 1) {
  const j = i + delta
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j]!, list[i]!]
}
