// Run: node --test supabase/functions/generate-fixes/logic.test.ts   (Node >= 22.18, no Deno needed)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mockJob, mockResume } from '../../../src/types/schemas.ts'
import {
  buildFixesPrompt,
  coerceJob,
  InvalidOutputError,
  sanitiseCoverLetter,
  sanitiseFixes,
  skillGap,
} from './logic.ts'

test('skillGap finds job skills missing from the resume', () => {
  assert.deepEqual(skillGap(mockResume, mockJob), {
    matched: ['python', 'pytorch'],
    missing: ['onnx', 'docker'],
  })
})

test('prompt labels bullets by index and mentions the gap', () => {
  const { prompt } = buildFixesPrompt(mockResume, mockJob, { coverLetter: false })
  assert.match(prompt, /\[experience 0\.1\] Reduced model size by 40% using quantization/)
  assert.match(prompt, /\[projects 0\.0\] Built a web app/)
  assert.match(prompt, /not found anywhere in the resume: onnx, docker/)
  assert.match(prompt, /Do not include a cover letter/)
})

test('sanitiseFixes keeps valid rewrites and uses the real original text', () => {
  const out = sanitiseFixes(
    {
      missingKeywords: [
        { keyword: 'ONNX', importance: 'high', tip: 'Export a model to ONNX.' },
        { keyword: 'onnx', importance: 'low', tip: 'duplicate' },
        { keyword: 'edge deployment', importance: 'bogus', tip: 'x' },
      ],
      bulletRewrites: [
        {
          section: 'experience',
          itemIndex: 0,
          bulletIndex: 1,
          original: 'model edited this',
          suggested: 'Cut model size 40% with int8 quantization for on-device inference',
          reason: 'Names the technique',
        },
        { section: 'experience', itemIndex: 5, bulletIndex: 0, suggested: 'out of range' },
        { section: 'education', itemIndex: 0, bulletIndex: 0, suggested: 'bad section' },
        {
          section: 'projects',
          itemIndex: 0,
          bulletIndex: 0,
          suggested: 'Built a web app for neighbours to share plant care',
        },
      ],
      overallNote: 'Good fit.',
      coverLetter: 'should be dropped',
    },
    mockResume,
    mockJob,
    { coverLetter: false },
  )

  assert.equal(out.bulletRewrites.length, 1)
  assert.equal(out.bulletRewrites[0]!.original, 'Reduced model size by 40% using quantization')
  assert.deepEqual(
    out.missingKeywords.map((k) => [k.keyword, k.importance]),
    [
      ['ONNX', 'high'],
      ['edge deployment', 'medium'],
      ['docker', 'medium'], // added back from the job's tagged skills
    ],
  )
  assert.equal(out.coverLetter, undefined)
})

test('sanitiseFixes keeps the cover letter only when asked', () => {
  const out = sanitiseFixes(
    { overallNote: 'ok', coverLetter: 'Dear Hiring Manager,' },
    mockResume,
    mockJob,
    {
      coverLetter: true,
    },
  )
  assert.equal(out.coverLetter, 'Dear Hiring Manager,')
})

test('sanitiseFixes rejects non-objects', () => {
  assert.throws(
    () => sanitiseFixes([], mockResume, mockJob, { coverLetter: false }),
    InvalidOutputError,
  )
  assert.throws(() => sanitiseCoverLetter({}), InvalidOutputError)
})

test('coerceJob fills defaults for a search-jobs result', () => {
  const job = coerceJob({ title: 'SWE Intern', type: 'weird', skills: ['go', 3] }, 'adzuna:42')
  assert.equal(job?.type, 'unknown')
  assert.deepEqual(job?.skills, ['go'])
  assert.equal(coerceJob({}, 'x'), null)
})
