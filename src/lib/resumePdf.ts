// Renders a ParsedResume as a single-column PDF with real, selectable text (ATS-friendly),
// laid out according to a ResumeStyle (template, fonts, spacing, section order...).
// pdf-lib is loaded lazily so it stays out of the main bundle.
import type { PDFFont, PDFPage, RGB } from 'pdf-lib'
import type { ParsedResume } from '@/types/schemas'
import {
  defaultStyle,
  formatDate,
  loadStyle,
  normaliseStyle,
  type ResumeStyle,
  type SectionId,
} from './resumeStyle'

const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const
const MM = 72 / 25.4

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

const hexToRgb = (hex: string, rgb: (r: number, g: number, b: number) => RGB): RGB => {
  const n = parseInt(hex.slice(1), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

export interface RenderResult {
  bytes: Uint8Array
  pages: number
  /** Scale applied by "fit on one page" (1 = not shrunk). */
  scale: number
  /** False when "fit on one page" was on but the content still needs more pages. */
  fits: boolean
}

/** One render pass at a given scale. Returns the document and its page count. */
async function render(r: ParsedResume, style: ResumeStyle, scale: number) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.setTitle(r.contact.name ? `${r.contact.name} – Resume` : 'Resume')
  if (r.contact.name) doc.setAuthor(r.contact.name)
  doc.setCreator('Dossier')

  const serif = style.font === 'serif'
  const regular = await doc.embedFont(serif ? StandardFonts.TimesRoman : StandardFonts.Helvetica)
  const bold = await doc.embedFont(
    serif ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold,
  )
  const italic = await doc.embedFont(
    serif ? StandardFonts.TimesRomanItalic : StandardFonts.HelveticaOblique,
  )
  const clean = cleaner(regular)

  const ink = rgb(0.1, 0.1, 0.1)
  const muted = rgb(0.36, 0.36, 0.36)
  const rule = rgb(0.6, 0.6, 0.6)
  const white = rgb(1, 1, 1)
  const accent = hexToRgb(style.accent, rgb)

  // Sizes scale from the body size; "fit on one page" shrinks everything together.
  const body = Math.max(7, style.fontSize * scale)
  const SIZE = { name: body * 1.8, contact: body * 0.95, heading: body * 1.1, body }
  const LINE = Math.max(1.1, 1.1 + (style.lineHeight - 1.1) * scale)
  const GAP = style.sectionGap * scale
  const MARGIN = Math.max(8, style.marginMm * scale) * MM
  const BULLET_INDENT = body * 1.2
  const [PAGE_W, PAGE_H] = PAGE_SIZES[style.pageSize]
  const CONTENT_W = PAGE_W - 2 * MARGIN
  const center = style.headerAlign === 'center'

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
      color?: RGB
      bullet?: boolean
      align?: 'left' | 'center'
    } = {},
  ) => {
    const text = clean(raw)
    if (!text) return
    const font = opts.font ?? regular
    const size = opts.size ?? SIZE.body
    const indent = opts.bullet ? BULLET_INDENT : 0
    const lh = size * LINE
    wrap(text, font, size, CONTENT_W - indent).forEach((line, i) => {
      ensure(lh)
      y -= lh
      if (opts.bullet && i === 0)
        page.drawText(style.bullet, {
          x: MARGIN + body * 0.2,
          y,
          size,
          font: regular,
          color: accent,
        })
      const x =
        opts.align === 'center'
          ? MARGIN + (CONTENT_W - font.widthOfTextAtSize(line, size)) / 2
          : MARGIN + indent
      page.drawText(line, { x, y, size, font, color: opts.color ?? ink })
    })
  }

  /** Bold left text with right-aligned muted dates on the same baseline. */
  const entryHeader = (left: string, right: string, sub?: string) => {
    const rightText = clean(right)
    const rightW = rightText ? regular.widthOfTextAtSize(rightText, SIZE.body) + 12 : 0
    const lines = wrap(clean(left), bold, SIZE.body, CONTENT_W - rightW)
    const lh = SIZE.body * LINE
    ensure(lh * (lines.length + (sub ? 1 : 0) + 1)) // keep header with its first bullet
    y -= body * 0.4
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
    if (sub) paragraph(sub, { font: italic, color: muted })
  }

  const heading = (raw: string) => {
    const title = clean(style.uppercaseHeadings ? raw.toUpperCase() : raw)
    const size = SIZE.heading
    const lh = size * LINE
    const band = style.headingStyle === 'band'
    ensure(lh + GAP + 8 + SIZE.body * LINE * 2) // don't orphan a heading at the bottom of a page
    y -= GAP + lh + (band ? 3 : 0)
    const w = bold.widthOfTextAtSize(title, size)
    const x = center && !band ? MARGIN + (CONTENT_W - w) / 2 : MARGIN + (band ? 6 : 0)
    if (band) {
      page.drawRectangle({
        x: MARGIN,
        y: y - size * 0.4,
        width: CONTENT_W,
        height: size * 1.45,
        color: accent,
      })
    }
    page.drawText(title, { x, y, size, font: bold, color: band ? white : accent })
    if (style.headingStyle === 'rule' || style.headingStyle === 'accent-rule') {
      y -= size * 0.4
      page.drawLine({
        start: { x: MARGIN, y },
        end: { x: MARGIN + CONTENT_W, y },
        thickness: style.headingStyle === 'accent-rule' ? 1.1 : 0.6,
        color: style.headingStyle === 'accent-rule' ? accent : rule,
      })
      y -= 2
    } else {
      y -= band ? size * 0.5 : 2
    }
  }

  const range = (start?: string, end?: string) =>
    start || end
      ? `${formatDate(start, style.dateFormat)} – ${end ? formatDate(end, style.dateFormat) : 'Present'}`
      : ''
  const sep = `  ${style.contactSeparator}  `

  // ---- Header ----
  const c = r.contact
  const align = center ? 'center' : 'left'
  paragraph(c.name || 'Your Name', { font: bold, size: SIZE.name, color: accent, align })
  y -= 2
  paragraph(
    [c.email, c.phone, c.location, ...c.links.map((l) => l.url)].filter(Boolean).join(sep),
    {
      size: SIZE.contact,
      color: muted,
      align,
    },
  )

  // ---- Sections, in the chosen order ----
  const { technical, tools, soft } = r.skills
  const renderers: Record<SectionId, { has: boolean; draw: () => void }> = {
    summary: { has: !!r.summary?.trim(), draw: () => paragraph(r.summary ?? '') },
    education: {
      has: r.education.length > 0,
      draw: () => {
        for (const e of r.education) {
          entryHeader(
            e.school,
            range(e.startDate, e.endDate),
            [e.degree, e.gpa && `GPA ${e.gpa}`].filter(Boolean).join(sep) || undefined,
          )
          for (const h of e.highlights) paragraph(h, { bullet: true })
        }
      },
    },
    experience: {
      has: r.experience.length > 0,
      draw: () => {
        for (const e of r.experience) {
          entryHeader(
            [e.title, e.company].filter(Boolean).join(', '),
            range(e.startDate, e.endDate),
            e.location,
          )
          for (const b of e.bullets) paragraph(b, { bullet: true })
        }
      },
    },
    projects: {
      has: r.projects.length > 0,
      draw: () => {
        for (const p of r.projects) {
          entryHeader(
            p.name,
            '',
            [p.techStack.join(', '), p.url].filter(Boolean).join(sep) || undefined,
          )
          if (p.description) paragraph(p.description)
          for (const b of p.bullets) paragraph(b, { bullet: true })
        }
      },
    },
    skills: {
      has: technical.length + tools.length + soft.length > 0,
      draw: () => {
        y -= body * 0.3
        if (style.skillsLayout === 'inline') {
          paragraph([...technical, ...tools, ...soft].join(', '))
          return
        }
        const row = (label: string, items: string[]) => {
          if (items.length) paragraph(`${label}: ${items.join(', ')}`)
        }
        row('Technical', technical)
        row('Tools', tools)
        row('Soft skills', soft)
      },
    },
    certifications: {
      has: r.certifications.length > 0,
      draw: () => {
        y -= body * 0.3
        for (const cert of r.certifications) paragraph(cert, { bullet: true })
      },
    },
  }

  for (const s of style.sections) {
    const section = renderers[s.id]
    if (!s.visible || !section.has) continue
    heading(s.title)
    if (s.id === 'summary') y -= body * 0.3
    section.draw()
  }

  return { doc, pages: doc.getPageCount() }
}

/** Renders with "fit on one page" applied, and reports the page count. */
export async function renderResumePdf(
  r: ParsedResume,
  styleInput: ResumeStyle = defaultStyle(),
): Promise<RenderResult> {
  const style = normaliseStyle(styleInput)
  let scale = 1
  let { doc, pages } = await render(r, style, scale)
  if (style.fitOnePage) {
    // Shrink in small steps, but never below ~78% (text would get too small to read).
    while (pages > 1 && scale > 0.78) {
      scale = Math.round((scale - 0.04) * 100) / 100
      ;({ doc, pages } = await render(r, style, scale))
    }
  }
  return {
    bytes: await doc.save(),
    pages,
    scale,
    fits: !style.fitOnePage || pages === 1,
  }
}

export async function resumeToPdf(r: ParsedResume, style?: ResumeStyle): Promise<Uint8Array> {
  return (await renderResumePdf(r, style)).bytes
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

/** Triggers a browser download of some bytes. */
export function downloadBytes(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Builds the PDF (with the resume's saved style unless one is given) and downloads it. */
export async function downloadResumePdf(r: ParsedResume, style?: ResumeStyle): Promise<void> {
  const bytes = await resumeToPdf(r, style ?? loadStyle(r))
  downloadBytes(bytes, resumePdfName(r), 'application/pdf')
}
