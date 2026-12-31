// Renders a ParsedResume as a single-column A4 PDF with real, selectable text (ATS-friendly).
// pdf-lib is loaded lazily so it stays out of the main bundle.
import type { PDFFont, PDFPage } from 'pdf-lib'
import type { ParsedResume } from '@/types/schemas'

const PAGE_W = 595.28 // A4 in points
const PAGE_H = 841.89
const MARGIN = 50
const CONTENT_W = PAGE_W - 2 * MARGIN
const BULLET_INDENT = 12

const SIZE = { name: 18, contact: 9.5, heading: 11, body: 10 }
const LINE = 1.3 // line height as a multiple of font size

// Standard PDF fonts only cover WinAnsi. Map common lookalikes, drop anything else so
// drawing never throws on emoji or CJK text.
const REPLACE: Record<string, string> = {
  '‐': '-',
  '‑': '-',
  '−': '-',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
  '●': '•',
  '▪': '•',
  '∙': '•',
  '→': '->',
}
function cleaner(font: PDFFont) {
  const ok = new Set(font.getCharacterSet())
  return (s: string) =>
    Array.from(s.replace(/[\r\n\t]+/g, ' '))
      .flatMap((ch) => Array.from(REPLACE[ch] ?? ch))
      .filter((ch) => ok.has(ch.codePointAt(0)!))
      .join('')
      .replace(/ {2,}/g, ' ')
      .trim()
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2024-08" -> "Aug 2024"; anything else is shown as written. */
const fmtDate = (d?: string) => {
  const m = d?.match(/^(\d{4})-(\d{2})/)
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined
  return m && month ? `${month} ${m[1]}` : (d ?? '')
}
const range = (start?: string, end?: string) =>
  start || end ? `${fmtDate(start)} – ${end ? fmtDate(end) : 'Present'}` : ''

export async function resumeToPdf(r: ParsedResume): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.setTitle(r.contact.name ? `${r.contact.name} – Resume` : 'Resume')
  if (r.contact.name) doc.setAuthor(r.contact.name)
  doc.setCreator('Dossier')

  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const clean = cleaner(regular)
  const ink = rgb(0.1, 0.1, 0.1)
  const muted = rgb(0.35, 0.35, 0.35)

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H])
  let y = PAGE_H - MARGIN

  const ensure = (h: number) => {
    if (y - h < MARGIN) {
      page = doc.addPage([PAGE_W, PAGE_H])
      y = PAGE_H - MARGIN
    }
  }

  const wrap = (text: string, font: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = []
    let line = ''
    for (const word of text.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next
        continue
      }
      if (line) lines.push(line)
      // A single word wider than the line (e.g. a long URL): hard-break it.
      line = word
      while (font.widthOfTextAtSize(line, size) > width) {
        let i = line.length - 1
        while (i > 1 && font.widthOfTextAtSize(line.slice(0, i), size) > width) i--
        lines.push(line.slice(0, i))
        line = line.slice(i)
      }
    }
    if (line) lines.push(line)
    return lines
  }

  const paragraph = (
    raw: string,
    opts: {
      font?: PDFFont
      size?: number
      color?: typeof ink
      indent?: number
      bullet?: boolean
    } = {},
  ) => {
    const text = clean(raw)
    if (!text) return
    const font = opts.font ?? regular
    const size = opts.size ?? SIZE.body
    const indent = (opts.indent ?? 0) + (opts.bullet ? BULLET_INDENT : 0)
    const lh = size * LINE
    wrap(text, font, size, CONTENT_W - indent).forEach((line, i) => {
      ensure(lh)
      y -= lh
      if (opts.bullet && i === 0)
        page.drawText('•', { x: MARGIN + indent - BULLET_INDENT + 2, y, size, font, color: ink })
      page.drawText(line, { x: MARGIN + indent, y, size, font, color: opts.color ?? ink })
    })
  }

  /** Bold left text with right-aligned muted dates on the same baseline. */
  const entryHeader = (left: string, right: string, sub?: string) => {
    const rightText = clean(right)
    const rightW = rightText ? regular.widthOfTextAtSize(rightText, SIZE.body) + 12 : 0
    const lines = wrap(clean(left), bold, SIZE.body, CONTENT_W - rightW)
    const lh = SIZE.body * LINE
    ensure(lh * (lines.length + (sub ? 1 : 0) + 1)) // keep header with its first bullet
    y -= 4
    lines.forEach((line, i) => {
      y -= lh
      page.drawText(line, { x: MARGIN, y, size: SIZE.body, font: bold, color: ink })
      if (i === 0 && rightText)
        page.drawText(rightText, {
          x: MARGIN + CONTENT_W - (rightW - 12),
          y,
          size: SIZE.body,
          font: regular,
          color: muted,
        })
    })
    if (sub) paragraph(sub, { color: muted })
  }

  const section = (title: string) => {
    const lh = SIZE.heading * LINE
    ensure(lh + 8 + SIZE.body * LINE * 2) // don't orphan a heading at the bottom of a page
    y -= 10 + lh
    page.drawText(title.toUpperCase(), { x: MARGIN, y, size: SIZE.heading, font: bold, color: ink })
    y -= 4
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN + CONTENT_W, y },
      thickness: 0.6,
      color: muted,
    })
    y -= 2
  }

  // ---- Header ----
  const c = r.contact
  paragraph(c.name || 'Your Name', { font: bold, size: SIZE.name })
  y -= 2
  paragraph(
    [c.email, c.phone, c.location, ...c.links.map((l) => l.url)].filter(Boolean).join('  |  '),
    { size: SIZE.contact, color: muted },
  )
  if (r.summary) {
    y -= 6
    paragraph(r.summary)
  }

  // ---- Sections ----
  if (r.education.length) {
    section('Education')
    for (const e of r.education) {
      entryHeader(
        e.school,
        range(e.startDate, e.endDate),
        [e.degree, e.gpa && `GPA ${e.gpa}`].filter(Boolean).join('  |  ') || undefined,
      )
      for (const h of e.highlights) paragraph(h, { bullet: true })
    }
  }
  if (r.experience.length) {
    section('Experience')
    for (const e of r.experience) {
      entryHeader(
        [e.title, e.company].filter(Boolean).join(', '),
        range(e.startDate, e.endDate),
        e.location,
      )
      for (const b of e.bullets) paragraph(b, { bullet: true })
    }
  }
  if (r.projects.length) {
    section('Projects')
    for (const p of r.projects) {
      entryHeader(
        p.name,
        '',
        [p.techStack.join(', '), p.url].filter(Boolean).join('  |  ') || undefined,
      )
      if (p.description) paragraph(p.description)
      for (const b of p.bullets) paragraph(b, { bullet: true })
    }
  }
  const { technical, tools, soft } = r.skills
  if (technical.length || tools.length || soft.length) {
    section('Skills')
    const row = (label: string, items: string[]) => {
      if (items.length) paragraph(`${label}: ${items.join(', ')}`)
    }
    row('Technical', technical)
    row('Tools', tools)
    row('Soft skills', soft)
  }
  if (r.certifications.length) {
    section('Certifications')
    for (const cert of r.certifications) paragraph(cert, { bullet: true })
  }

  return doc.save()
}

/** "Jane Tan - Tailored - Acme SWE Intern.pdf", safe for every OS. */
export function resumePdfName(r: ParsedResume): string {
  const base = [r.contact.name, r.label].filter(Boolean).join(' - ') || 'Resume'
  return `${base
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)}.pdf`
}

/** Builds the PDF and triggers a browser download. */
export async function downloadResumePdf(r: ParsedResume): Promise<void> {
  const bytes = await resumeToPdf(r)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = resumePdfName(r)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
