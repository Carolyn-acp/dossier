// Run: node --test src/features/resume/__tests__/draft.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mockResume } from '../../../types/schemas.ts'
import {
  blockingErrors,
  checklist,
  cleanDraft,
  draftFrom,
  emptyDraft,
  move,
} from '../builder/draft.ts'

test('a blank draft cannot be saved until name and email are filled in', () => {
  const d = emptyDraft()
  assert.deepEqual(blockingErrors(d), ['Add your full name.', 'Add an email address.'])
  d.contact.name = 'Teo Yi Ting'
  d.contact.email = 'not-an-email'
  assert.deepEqual(blockingErrors(d), ['The email address looks incomplete.'])
  d.contact.email = 'yt@example.com'
  assert.deepEqual(blockingErrors(d), [])
})

test('half-filled entries are reported, untouched blank ones are not', () => {
  const d = emptyDraft('yt@example.com')
  d.contact.name = 'YT'
  d.experience[0]!.title = 'Digital Ambassador'
  d.projects.push({ name: '', techStack: [], bullets: ['Did a thing'] })
  assert.deepEqual(blockingErrors(d), [
    'Experience 1: add both the role and the organisation.',
    'Project 1: give the project a name.',
  ])
})

test('cleanDraft trims, drops blanks, normalises skills and dedupes', () => {
  const d = emptyDraft()
  d.label = '  '
  d.contact = {
    name: '  YT ',
    email: 'yt@example.com',
    phone: ' ',
    links: [{ type: 'github', url: ' ' }],
  }
  d.summary = '   '
  d.education = [
    {
      school: 'SMU',
      degree: 'BSc IS',
      startDate: '2024-08',
      endDate: '',
      highlights: ['', ' Dean’s List '],
    },
    { school: '', degree: '', highlights: [] },
  ]
  d.experience = [{ company: 'M1', title: 'Ambassador', bullets: ['  Managed   queues ', ''] }]
  d.projects = [{ name: 'Dossier', techStack: ['Vue.js', 'TS', 'vue'], bullets: [] }]
  d.skills = {
    technical: ['JS', 'javascript', ' Python '],
    tools: ['Git'],
    soft: ['Teamwork', 'teamwork'],
  }
  d.certifications = ['', 'AWS CCP', 'aws ccp']

  const c = cleanDraft(d)
  assert.equal(c.label, 'Base resume')
  assert.deepEqual(c.contact, {
    name: 'YT',
    email: 'yt@example.com',
    phone: undefined,
    location: undefined,
    links: [],
  })
  assert.equal(c.summary, undefined)
  assert.equal(c.education.length, 1)
  assert.equal(c.education[0]!.endDate, undefined) // blank end date = Present
  assert.deepEqual(c.education[0]!.highlights, ['Dean’s List'])
  assert.deepEqual(c.experience[0]!.bullets, ['Managed queues'])
  assert.deepEqual(c.projects[0]!.techStack, ['vue', 'typescript'])
  assert.deepEqual(c.skills, {
    technical: ['javascript', 'python'],
    tools: ['git'],
    soft: ['Teamwork'],
  })
  assert.deepEqual(c.certifications, ['AWS CCP'])
})

test('draftFrom makes an independent copy with an editable summary', () => {
  const src = { ...mockResume, summary: undefined }
  const d = draftFrom(src)
  d.experience[0]!.bullets.push('new')
  assert.notEqual(src.experience[0]!.bullets.at(-1), 'new')
  assert.equal(d.summary, '')
})

test('checklist rewards quantified bullets and enough skills', () => {
  const d = draftFrom(mockResume)
  const byId = Object.fromEntries(checklist(d).map((c) => [c.id, c.done]))
  assert.equal(byId.education, true)
  assert.equal(byId.skills, true) // 4 technical + 2 tools
  assert.equal(byId.metrics, false) // 1 of 3 bullets has a number
  d.experience[0]!.bullets[0] = 'Deployed 3 models on a microcontroller'
  assert.equal(checklist(d).find((c) => c.id === 'metrics')!.done, true)
})

test('move swaps neighbours and ignores moves past the ends', () => {
  const xs = ['a', 'b', 'c']
  move(xs, 0, -1)
  move(xs, 2, 1)
  assert.deepEqual(xs, ['a', 'b', 'c'])
  move(xs, 0, 1)
  assert.deepEqual(xs, ['b', 'a', 'c'])
})
