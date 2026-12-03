// Feature 4 rules: how an application moves between statuses. Pure functions (type-only
// imports) so they can be unit tested with plain Node: see __tests__/status.test.ts.
//
//   saved ──(save package)──> prepared ──(user ticks "I've reviewed this")──> reviewed
//     ──(user confirms they applied)──> submitted ──> interview / rejected
//
// The app never submits anything itself. "submitted" only records that the user, after reviewing,
// opened the employer's page and confirmed they applied. It requires reviewedAt (the DB trigger enforces this too).
// Editing the package after review sends it back to "prepared", so the review always covers
// exactly what is sent.
import type { Application, ApplicationStatus, Job, ParsedResume } from '@/types/schemas'

export type Prepared = NonNullable<Application['prepared']>
type Answer = Prepared['answers'][number]

export const STATUSES: ApplicationStatus[] = [
  'saved',
  'prepared',
  'reviewed',
  'submitted',
  'interview',
  'rejected',
]

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  saved: 'Saved',
  prepared: 'Prepared',
  reviewed: 'Reviewed',
  submitted: 'Submitted',
  interview: 'Interview',
  rejected: 'Rejected',
}

export class TransitionError extends Error {}

const SENT: ApplicationStatus[] = ['submitted', 'interview', 'rejected']
export const isSent = (a: Pick<Application, 'status'>) => SENT.includes(a.status)

/** Save the resume / cover letter / answers. Any change after review requires a new review. */
export function savePackage(
  app: Application,
  pkg: { resumeId: string; prepared: Prepared },
  now: string,
): Application {
  if (isSent(app))
    throw new TransitionError('This application was already submitted; its package is locked.')
  return {
    ...app,
    resumeId: pkg.resumeId,
    prepared: pkg.prepared,
    status: 'prepared',
    reviewedAt: undefined,
    updatedAt: now,
  }
}

/** Only called from the review screen after the user ticks "I've reviewed this". */
export function confirmReview(app: Application, userTicked: boolean, now: string): Application {
  if (!userTicked) throw new TransitionError('Tick "I\'ve reviewed this" first.')
  if (app.status !== 'prepared') {
    throw new TransitionError(
      `Only a prepared application can be reviewed (status is ${app.status}).`,
    )
  }
  return { ...app, status: 'reviewed', reviewedAt: now, updatedAt: now }
}

/** Records that the user opened the employer's application page after reviewing. */
export function markSubmitted(app: Application, now: string): Application {
  if (app.status !== 'reviewed' || !app.reviewedAt) {
    throw new TransitionError('Review the application before submitting it.')
  }
  return { ...app, status: 'submitted', submittedAt: now, updatedAt: now }
}

/** Undo an accidental "submitted" (e.g. the user closed the page without applying). */
export function undoSubmitted(app: Application, now: string): Application {
  if (app.status !== 'submitted')
    throw new TransitionError('Only a submitted application can be undone.')
  return { ...app, status: 'reviewed', submittedAt: undefined, updatedAt: now }
}

/** Outcome after submitting. */
export function setOutcome(
  app: Application,
  status: Extract<ApplicationStatus, 'submitted' | 'interview' | 'rejected'>,
  now: string,
): Application {
  if (!isSent(app)) throw new TransitionError('Set an outcome only after submitting.')
  return { ...app, status, updatedAt: now }
}

// ---------------------------------------------------------------------------
// Review helpers
// ---------------------------------------------------------------------------

/** Placeholders like [X%] or [N] left by fix suggestions, which must not be sent as-is. */
export function findPlaceholders(texts: string[]): string[] {
  const found = new Set<string>()
  for (const t of texts) for (const m of t.matchAll(/\[[^\]\n]{1,20}\]/g)) found.add(m[0])
  return [...found]
}

export function isExpired(job: Pick<Job, 'expiresAt'>, now = new Date()): boolean {
  return !!job.expiresAt && new Date(job.expiresAt).getTime() < now.getTime()
}

/** Things the user should look at before confirming the review. Empty = nothing flagged. */
export function reviewWarnings(input: {
  job: Pick<Job, 'expiresAt' | 'applyUrl'>
  resumeText: string
  prepared: Prepared
}): string[] {
  const warnings: string[] = []
  if (isExpired(input.job)) warnings.push('This posting has passed its closing date.')
  if (!input.job.applyUrl) warnings.push('This job has no application link.')
  const placeholders = findPlaceholders([
    input.resumeText,
    input.prepared.coverLetter ?? '',
    ...input.prepared.answers.map((a) => a.answer),
  ])
  if (placeholders.length) {
    warnings.push(`Fill in or remove the placeholders: ${placeholders.join(', ')}.`)
  }
  const empty = input.prepared.answers.filter((a) => a.question.trim() && !a.answer.trim()).length
  if (empty) warnings.push(`${empty} answer${empty === 1 ? ' is' : 's are'} still empty.`)
  return warnings
}

/** Common Singapore internship form questions, pre-filled from the resume where possible. */
export function suggestedAnswers(
  resume: ParsedResume | null,
  job: Pick<Job, 'company' | 'durationMonths'>,
): Answer[] {
  const grad = resume?.education.find((e) => e.endDate)?.endDate ?? ''
  const links = resume?.contact.links.map((l) => l.url).join(', ') ?? ''
  return [
    { question: 'Earliest start date', answer: '' },
    {
      question: 'Internship duration you are available for',
      answer: job.durationMonths ? `${job.durationMonths} months` : '',
    },
    { question: 'Expected graduation date', answer: grad },
    {
      question: 'Are you a Singapore Citizen or PR, or will you need a work pass?',
      answer: '',
    },
    { question: `Why are you interested in ${job.company || 'this company'}?`, answer: '' },
    { question: 'LinkedIn / GitHub / portfolio', answer: links },
  ]
}
