// Run: node --test src/features/applications/__tests__/status.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Application } from '../../../types/schemas.ts'
import { mockJob, mockResume } from '../../../types/schemas.ts'
import {
  confirmReview,
  findPlaceholders,
  markSubmitted,
  reviewWarnings,
  savePackage,
  setOutcome,
  suggestedAnswers,
  TransitionError,
  undoSubmitted,
} from '../status.ts'

const T = '2026-11-30T00:00:00Z'
const saved: Application = {
  id: 'a1',
  userId: 'u1',
  jobId: 'j1',
  resumeId: 'r1',
  status: 'saved',
  updatedAt: T,
}
const pkg = { resumeId: 'r2', prepared: { coverLetter: 'Hi', answers: [] } }

test('happy path: saved -> prepared -> reviewed -> submitted -> interview', () => {
  const prepared = savePackage(saved, pkg, T)
  assert.equal(prepared.status, 'prepared')
  assert.equal(prepared.resumeId, 'r2')
  const reviewed = confirmReview(prepared, true, T)
  assert.equal(reviewed.status, 'reviewed')
  assert.equal(reviewed.reviewedAt, T)
  const submitted = markSubmitted(reviewed, T)
  assert.equal(submitted.status, 'submitted')
  assert.equal(submitted.submittedAt, T)
  assert.equal(setOutcome(submitted, 'interview', T).status, 'interview')
})

test('cannot submit without review, or review without the tick', () => {
  assert.throws(() => markSubmitted(saved, T), TransitionError)
  const prepared = savePackage(saved, pkg, T)
  assert.throws(() => markSubmitted(prepared, T), TransitionError)
  assert.throws(() => confirmReview(prepared, false, T), TransitionError)
  assert.throws(() => confirmReview(saved, true, T), TransitionError)
})

test('editing after review clears the review', () => {
  const reviewed = confirmReview(savePackage(saved, pkg, T), true, T)
  const edited = savePackage(reviewed, { ...pkg, prepared: { answers: [] } }, T)
  assert.equal(edited.status, 'prepared')
  assert.equal(edited.reviewedAt, undefined)
  assert.throws(() => markSubmitted(edited, T), TransitionError)
})

test('submitted package is locked; undo goes back to reviewed', () => {
  const submitted = markSubmitted(confirmReview(savePackage(saved, pkg, T), true, T), T)
  assert.throws(() => savePackage(submitted, pkg, T), TransitionError)
  const undone = undoSubmitted(submitted, T)
  assert.equal(undone.status, 'reviewed')
  assert.equal(undone.submittedAt, undefined)
  assert.throws(() => setOutcome(saved, 'rejected', T), TransitionError)
})

test('review warnings: expiry, placeholders, empty answers', () => {
  assert.deepEqual(findPlaceholders(['cut size by [X%]', 'used by [N] users', '[X%] again']), [
    '[X%]',
    '[N]',
  ])
  const warnings = reviewWarnings({
    job: { expiresAt: '2020-01-01T00:00:00Z', applyUrl: '' },
    resumeText: 'improved by [X%]',
    prepared: { answers: [{ question: 'Start date', answer: '' }] },
  })
  assert.equal(warnings.length, 4)
  assert.deepEqual(
    reviewWarnings({ job: mockJob, resumeText: 'ok', prepared: { answers: [] } }),
    [],
  )
})

test('suggested answers pre-fill from the job and resume', () => {
  const answers = suggestedAnswers(mockResume, mockJob)
  assert.equal(answers.find((a) => a.question.includes('duration'))?.answer, '6 months')
  assert.equal(
    answers.find((a) => a.question.includes('LinkedIn'))?.answer,
    'https://github.com/alextan',
  )
  assert.ok(answers.some((a) => a.question.includes('Acme AI')))
})
