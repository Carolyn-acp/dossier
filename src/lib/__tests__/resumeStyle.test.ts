// Run: node --test src/lib/__tests__/resumeStyle.test.ts
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyTemplate,
  defaultStyle,
  formatDate,
  isPristineTemplate,
  loadStyle,
  normaliseStyle,
  saveDefaultStyle,
  saveStyle,
  templateById,
} from '../resumeStyle.ts'

// Minimal in-memory localStorage for the persistence helpers.
const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}
beforeEach(() => store.clear())

test('switching template resets the look but keeps sections and other choices', () => {
  const s = defaultStyle()
  s.sections[0]!.visible = false
  s.sections[1]!.title = 'Studies'
  s.dateFormat = 'long'
  s.pageSize = 'letter'
  s.fontSize = 12
  const m = applyTemplate(s, 'modern')
  assert.equal(m.template, 'modern')
  assert.equal(m.fontSize, templateById('modern').look.fontSize)
  assert.equal(m.accent, templateById('modern').look.accent)
  assert.equal(m.sections[0]!.visible, false)
  assert.equal(m.sections[1]!.title, 'Studies')
  assert.equal(m.dateFormat, 'long')
  assert.equal(m.pageSize, 'letter')
  assert.equal(isPristineTemplate(m), true)
  m.accent = '#123456'
  assert.equal(isPristineTemplate(m), false)
})

test('normaliseStyle repairs junk, clamps numbers and restores missing sections', () => {
  const s = normaliseStyle({
    template: 'nope',
    fontSize: 99,
    lineHeight: 'big',
    accent: 'red',
    bullet: '★',
    sections: [
      { id: 'skills', visible: false, title: '  ' },
      { id: 'skills', visible: true, title: 'dup' },
      { id: 'hobbies', visible: true, title: 'Hobbies' },
      { id: 'experience', title: 'Work' },
    ],
  })
  assert.equal(s.template, 'classic')
  assert.equal(s.fontSize, 12)
  assert.equal(s.lineHeight, templateById('classic').look.lineHeight)
  assert.equal(s.accent, templateById('classic').look.accent)
  assert.equal(s.bullet, '•')
  assert.deepEqual(
    s.sections.map((x) => [x.id, x.visible, x.title]),
    [
      ['skills', false, 'Skills'],
      ['experience', true, 'Work'],
      ['summary', true, 'Summary'],
      ['education', true, 'Education'],
      ['projects', true, 'Projects'],
      ['certifications', true, 'Certifications'],
    ],
  )
  assert.deepEqual(normaliseStyle(null), defaultStyle())
})

test('formatDate supports every format and leaves other text alone', () => {
  assert.equal(formatDate('2024-08', 'short'), 'Aug 2024')
  assert.equal(formatDate('2024-08', 'long'), 'August 2024')
  assert.equal(formatDate('2024-08', 'numeric'), '08/2024')
  assert.equal(formatDate('2024-08', 'iso'), '2024-08')
  assert.equal(formatDate('2024', 'short'), '2024')
  assert.equal(formatDate('2024-13', 'short'), '2024-13')
  assert.equal(formatDate(undefined, 'short'), '')
})

test('loadStyle prefers the resume, then its base resume, then the default', () => {
  assert.deepEqual(loadStyle({ id: 'r1' }), defaultStyle())
  saveDefaultStyle(applyTemplate(defaultStyle(), 'compact'))
  assert.equal(loadStyle({ id: 'r1' }).template, 'compact')
  saveStyle('base', applyTemplate(defaultStyle(), 'elegant'))
  assert.equal(loadStyle({ id: 'tailored', baseResumeId: 'base' }).template, 'elegant')
  saveStyle('tailored', applyTemplate(defaultStyle(), 'bold'))
  assert.equal(loadStyle({ id: 'tailored', baseResumeId: 'base' }).template, 'bold')
  store.set('dossier:resume-style:broken', '{not json')
  assert.equal(loadStyle({ id: 'broken' }).template, 'compact')
})
