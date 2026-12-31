// How a resume looks when exported: template, typography, spacing, section order and naming.
// Kept separate from the resume content and stored in this browser (per resume, plus a personal
// default), so it needs no database change. Pure module: runs under `node --test`.

export type TemplateId = 'classic' | 'modern' | 'elegant' | 'compact' | 'bold'
export type SectionId =
  'summary' | 'education' | 'experience' | 'projects' | 'skills' | 'certifications'
export type FontFamily = 'sans' | 'serif'
export type HeadingStyle = 'rule' | 'accent-rule' | 'plain' | 'band'
export type DateFormat = 'short' | 'long' | 'numeric' | 'iso'
export type PageSize = 'a4' | 'letter'

export interface ResumeStyle {
  template: TemplateId
  font: FontFamily
  /** Body text size in points; headings and the name scale from it. */
  fontSize: number
  /** Line height as a multiple of the font size. */
  lineHeight: number
  /** Page margin in millimetres. */
  marginMm: number
  /** Extra space between sections, in points. */
  sectionGap: number
  accent: string // #rrggbb
  headerAlign: 'left' | 'center'
  headingStyle: HeadingStyle
  uppercaseHeadings: boolean
  dateFormat: DateFormat
  bullet: '•' | '–' | '›' | '·'
  contactSeparator: '|' | '·' | '•'
  /** "Technical: …" rows, or one combined list. */
  skillsLayout: 'grouped' | 'inline'
  pageSize: PageSize
  /** Shrink text and spacing (within limits) so everything fits on one page. */
  fitOnePage: boolean
  sections: { id: SectionId; visible: boolean; title: string }[]
}

export const SECTION_LABELS: Record<SectionId, string> = {
  summary: 'Summary',
  education: 'Education',
  experience: 'Experience',
  projects: 'Projects',
  skills: 'Skills',
  certifications: 'Certifications',
}

const defaultSections = (): ResumeStyle['sections'] =>
  (['summary', 'education', 'experience', 'projects', 'skills', 'certifications'] as const).map(
    (id) => ({ id, visible: true, title: SECTION_LABELS[id] }),
  )

/** The look-related fields a template sets; picking a template resets these only. */
type TemplateLook = Pick<
  ResumeStyle,
  | 'font'
  | 'fontSize'
  | 'lineHeight'
  | 'marginMm'
  | 'sectionGap'
  | 'accent'
  | 'headerAlign'
  | 'headingStyle'
  | 'uppercaseHeadings'
  | 'bullet'
  | 'contactSeparator'
>

export interface Template {
  id: TemplateId
  name: string
  description: string
  look: TemplateLook
}

export const TEMPLATES: Template[] = [
  {
    id: 'classic',
    name: 'Classic',
    description: 'Clean and safe for any application.',
    look: {
      font: 'sans',
      fontSize: 10,
      lineHeight: 1.3,
      marginMm: 18,
      sectionGap: 10,
      accent: '#1a1a1a',
      headerAlign: 'left',
      headingStyle: 'rule',
      uppercaseHeadings: true,
      bullet: '•',
      contactSeparator: '|',
    },
  },
  {
    id: 'modern',
    name: 'Modern',
    description: 'Colour accents on your name and headings.',
    look: {
      font: 'sans',
      fontSize: 10,
      lineHeight: 1.35,
      marginMm: 18,
      sectionGap: 12,
      accent: '#1d4ed8',
      headerAlign: 'left',
      headingStyle: 'accent-rule',
      uppercaseHeadings: true,
      bullet: '›',
      contactSeparator: '·',
    },
  },
  {
    id: 'elegant',
    name: 'Elegant',
    description: 'Serif type with a centred header.',
    look: {
      font: 'serif',
      fontSize: 10.5,
      lineHeight: 1.3,
      marginMm: 20,
      sectionGap: 10,
      accent: '#7f1d1d',
      headerAlign: 'center',
      headingStyle: 'rule',
      uppercaseHeadings: true,
      bullet: '•',
      contactSeparator: '•',
    },
  },
  {
    id: 'compact',
    name: 'Compact',
    description: 'Tighter spacing to fit more on one page.',
    look: {
      font: 'sans',
      fontSize: 9,
      lineHeight: 1.2,
      marginMm: 12,
      sectionGap: 6,
      accent: '#0f766e',
      headerAlign: 'left',
      headingStyle: 'plain',
      uppercaseHeadings: true,
      bullet: '–',
      contactSeparator: '|',
    },
  },
  {
    id: 'bold',
    name: 'Bold',
    description: 'Filled heading bars that stand out.',
    look: {
      font: 'sans',
      fontSize: 10,
      lineHeight: 1.3,
      marginMm: 16,
      sectionGap: 10,
      accent: '#334155',
      headerAlign: 'left',
      headingStyle: 'band',
      uppercaseHeadings: true,
      bullet: '•',
      contactSeparator: '|',
    },
  },
]

export const ACCENT_SWATCHES = [
  { name: 'Black', value: '#1a1a1a' },
  { name: 'Slate', value: '#334155' },
  { name: 'Navy', value: '#1e3a8a' },
  { name: 'Blue', value: '#1d4ed8' },
  { name: 'Teal', value: '#0f766e' },
  { name: 'Green', value: '#166534' },
  { name: 'Burgundy', value: '#7f1d1d' },
  { name: 'Purple', value: '#6b21a8' },
]

export const LIMITS = {
  fontSize: { min: 8, max: 12, step: 0.5 },
  lineHeight: { min: 1.1, max: 1.7, step: 0.05 },
  marginMm: { min: 8, max: 30, step: 1 },
  sectionGap: { min: 2, max: 24, step: 1 },
} as const

export function templateById(id: TemplateId): Template {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0]!
}

export function defaultStyle(): ResumeStyle {
  return {
    template: 'classic',
    ...templateById('classic').look,
    dateFormat: 'short',
    skillsLayout: 'grouped',
    pageSize: 'a4',
    fitOnePage: false,
    sections: defaultSections(),
  }
}

/** Switches template: resets its look, keeps sections, dates, page size and other choices. */
export function applyTemplate(style: ResumeStyle, id: TemplateId): ResumeStyle {
  return { ...style, template: id, ...templateById(id).look }
}

/** True when the style's look still matches its template (nothing tweaked by hand). */
export function isPristineTemplate(style: ResumeStyle): boolean {
  const look = templateById(style.template).look
  return (Object.keys(look) as (keyof TemplateLook)[]).every((k) => style[k] === look[k])
}

// ---------- validation (stored values may be old, partial or hand-edited) ----------

const clamp = (n: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback
const HEX_RE = /^#[0-9a-f]{6}$/i

/** Fills in anything missing or invalid, so rendering never sees a broken style. */
export function normaliseStyle(input: unknown): ResumeStyle {
  const base = defaultStyle()
  if (!input || typeof input !== 'object') return base
  const s = input as Partial<Record<keyof ResumeStyle, unknown>>
  const template = oneOf(
    s.template,
    TEMPLATES.map((t) => t.id),
    base.template,
  )
  const look = templateById(template).look

  // Keep the stored order and titles, drop unknown ids, append any missing sections.
  const known = new Set<SectionId>(base.sections.map((x) => x.id))
  const seen = new Set<SectionId>()
  const sections: ResumeStyle['sections'] = []
  for (const raw of Array.isArray(s.sections) ? s.sections : []) {
    const id = (raw as { id?: unknown })?.id as SectionId
    if (!known.has(id) || seen.has(id)) continue
    seen.add(id)
    const title = (raw as { title?: unknown }).title
    sections.push({
      id,
      visible: (raw as { visible?: unknown }).visible !== false,
      title: typeof title === 'string' && title.trim() ? title.slice(0, 40) : SECTION_LABELS[id],
    })
  }
  for (const x of base.sections) if (!seen.has(x.id)) sections.push(x)

  return {
    template,
    font: oneOf(s.font, ['sans', 'serif'] as const, look.font),
    fontSize: clamp(s.fontSize, LIMITS.fontSize, look.fontSize),
    lineHeight: clamp(s.lineHeight, LIMITS.lineHeight, look.lineHeight),
    marginMm: clamp(s.marginMm, LIMITS.marginMm, look.marginMm),
    sectionGap: clamp(s.sectionGap, LIMITS.sectionGap, look.sectionGap),
    accent: typeof s.accent === 'string' && HEX_RE.test(s.accent) ? s.accent : look.accent,
    headerAlign: oneOf(s.headerAlign, ['left', 'center'] as const, look.headerAlign),
    headingStyle: oneOf(
      s.headingStyle,
      ['rule', 'accent-rule', 'plain', 'band'] as const,
      look.headingStyle,
    ),
    uppercaseHeadings:
      typeof s.uppercaseHeadings === 'boolean' ? s.uppercaseHeadings : look.uppercaseHeadings,
    dateFormat: oneOf(s.dateFormat, ['short', 'long', 'numeric', 'iso'] as const, base.dateFormat),
    bullet: oneOf(s.bullet, ['•', '–', '›', '·'] as const, look.bullet),
    contactSeparator: oneOf(s.contactSeparator, ['|', '·', '•'] as const, look.contactSeparator),
    skillsLayout: oneOf(s.skillsLayout, ['grouped', 'inline'] as const, base.skillsLayout),
    pageSize: oneOf(s.pageSize, ['a4', 'letter'] as const, base.pageSize),
    fitOnePage: s.fitOnePage === true,
    sections,
  }
}

// ---------- dates ----------

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** "2024-08" in the chosen format; anything that isn't YYYY-MM is shown as written. */
export function formatDate(d: string | undefined, format: DateFormat): string {
  const m = d?.match(/^(\d{4})-(\d{2})/)
  const i = m ? Number(m[2]) - 1 : -1
  if (!m || i < 0 || i > 11) return d ?? ''
  switch (format) {
    case 'long':
      return `${MONTHS_LONG[i]} ${m[1]}`
    case 'numeric':
      return `${m[2]}/${m[1]}`
    case 'iso':
      return `${m[1]}-${m[2]}`
    default:
      return `${MONTHS_SHORT[i]} ${m[1]}`
  }
}

// ---------- persistence (browser only) ----------

const KEY_PREFIX = 'dossier:resume-style:'
const DEFAULT_KEY = `${KEY_PREFIX}default`

function read(key: string): ResumeStyle | null {
  try {
    const raw = globalThis.localStorage?.getItem(key)
    return raw ? normaliseStyle(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

/**
 * The style to use for a resume: its own saved style, else the one saved for the resume it
 * was tailored from, else the user's default, else Classic.
 */
export function loadStyle(resume: { id?: string; baseResumeId?: string | null }): ResumeStyle {
  return (
    (resume.id && read(KEY_PREFIX + resume.id)) ||
    (resume.baseResumeId && read(KEY_PREFIX + resume.baseResumeId)) ||
    read(DEFAULT_KEY) ||
    defaultStyle()
  )
}

export function hasOwnStyle(resumeId: string | undefined): boolean {
  return !!resumeId && !!read(KEY_PREFIX + resumeId)
}

export function saveStyle(resumeId: string, style: ResumeStyle) {
  globalThis.localStorage?.setItem(KEY_PREFIX + resumeId, JSON.stringify(style))
}

export function saveDefaultStyle(style: ResumeStyle) {
  globalThis.localStorage?.setItem(DEFAULT_KEY, JSON.stringify(style))
}

export function clearStyle(resumeId: string) {
  globalThis.localStorage?.removeItem(KEY_PREFIX + resumeId)
}
