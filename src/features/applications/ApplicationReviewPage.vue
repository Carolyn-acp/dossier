<script setup lang="ts">
// Feature 4: prepare one application, review it, then open the employer's page.
// Nothing is ever submitted automatically: the user ticks "I've reviewed this", confirms, and
// only then can open the apply link, which records the application as Submitted.
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import type { ApplicationStatus, ParsedResume } from '@/types/schemas'
import { errorMessage, listResumes } from '@/features/fixes/data'
import { resumeToText } from '@/features/fixes/tailor'
import { useResumePdf } from '@/composables/useResumePdf'
import { useApplicationsStore } from './store'
import {
  confirmReview,
  isExpired,
  isSent,
  markSubmitted,
  reviewWarnings,
  savePackage,
  setOutcome,
  STATUS_LABEL,
  suggestedAnswers,
  undoSubmitted,
  type Prepared,
} from './status'
import { STATUS_CLASS } from './statusStyle'

const props = defineProps<{ id: string }>()
const store = useApplicationsStore()
const router = useRouter()

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const entry = computed(() => store.get(props.id))
const app = computed(() => entry.value?.app)
const job = computed(() => entry.value?.job)
const locked = computed(() => !!app.value && isSent(app.value))

// ---------- draft package (edited locally until "Save package") ----------

interface Draft {
  resumeId: string
  coverLetter: string
  answers: Prepared['answers']
}
const draft = ref<Draft>({ resumeId: '', coverLetter: '', answers: [] })
const notes = ref('')

function savedDraft(): Draft {
  const a = app.value
  return {
    resumeId: a?.resumeId ?? '',
    coverLetter: a?.prepared?.coverLetter ?? '',
    answers: a?.prepared?.answers ?? [],
  }
}
function resetDraft() {
  draft.value = JSON.parse(JSON.stringify(savedDraft()))
  notes.value = app.value?.notes ?? ''
}
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(savedDraft()))

const draftPrepared = computed<Prepared>(() => ({
  coverLetter: draft.value.coverLetter.trim() ? draft.value.coverLetter : undefined,
  answers: draft.value.answers.filter((a) => a.question.trim() || a.answer.trim()),
}))

// ---------- resume choice ----------

const resumes = ref<ParsedResume[]>([])
const selectedResume = computed(
  () => resumes.value.find((r) => r.id === draft.value.resumeId) ?? null,
)
const resumeText = computed(() => (selectedResume.value ? resumeToText(selectedResume.value) : ''))
const showResume = ref(false)

onMounted(async () => {
  await store.load()
  if (entry.value) {
    let stored: ParsedResume[] = []
    try {
      stored = await listResumes()
    } catch {
      // Offline / not configured: only the resume snapshot is available.
    }
    const own = entry.value.resume
    // A stored application can only point at a stored resume (foreign key).
    resumes.value = entry.value.local
      ? [...(own ? [own] : []), ...stored.filter((r) => r.id !== own?.id)]
      : stored.length
        ? stored
        : own
          ? [own]
          : []
    resetDraft()
  }
  loading.value = false
})

// ---------- review ----------

const ticked = ref(false)
const warnings = computed(() =>
  job.value
    ? reviewWarnings({
        job: job.value,
        resumeText: resumeText.value,
        prepared: draftPrepared.value,
      })
    : [],
)

// ---------- actions ----------

async function run(action: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}

const now = () => new Date().toISOString()

const savePkg = () =>
  run(async () => {
    const next = savePackage(
      app.value!,
      { resumeId: draft.value.resumeId, prepared: draftPrepared.value },
      now(),
    )
    await store.update(props.id, { ...next, notes: notes.value || undefined }, selectedResume.value)
    resetDraft()
    ticked.value = false
  })

const confirm = () =>
  run(async () => {
    if (dirty.value) throw new Error('Save or discard your changes before confirming the review.')
    await store.update(props.id, confirmReview(app.value!, ticked.value, now()))
  })

// Opening the employer's page is not the same as applying, so the status only changes when the
// user then says they submitted it.
const openedFor = ref('')
function openApplicationPage() {
  if (!job.value?.applyUrl) return
  // Open synchronously in the click handler so popup blockers allow it.
  window.open(job.value.applyUrl, '_blank', 'noopener,noreferrer')
  openedFor.value = props.id
}

const confirmSubmitted = () =>
  run(async () => {
    await store.update(props.id, markSubmitted(app.value!, now()))
  })

const undo = () =>
  run(async () => {
    await store.update(props.id, undoSubmitted(app.value!, now()))
    ticked.value = false
  })

const changeOutcome = (
  status: Extract<ApplicationStatus, 'submitted' | 'interview' | 'rejected'>,
) =>
  run(async () => {
    await store.update(props.id, setOutcome(app.value!, status, now()))
  })

function saveNotes() {
  if (!app.value || (notes.value || undefined) === app.value.notes) return
  run(async () => {
    await store.update(props.id, {
      ...app.value!,
      notes: notes.value || undefined,
      updatedAt: now(),
    })
  })
}

const remove = () => {
  if (!window.confirm('Delete this application from your tracker?')) return
  run(async () => {
    await store.remove(props.id)
    await router.push('/applications')
  })
}

function addCommonQuestions() {
  const have = new Set(draft.value.answers.map((a) => a.question.trim().toLowerCase()))
  const extra = suggestedAnswers(selectedResume.value, job.value!).filter(
    (a) => !have.has(a.question.toLowerCase()),
  )
  draft.value.answers.push(...extra)
}

const pdf = useResumePdf()

const copied = ref('')
async function copy(text: string, what: string) {
  await navigator.clipboard.writeText(text)
  copied.value = what
  setTimeout(() => (copied.value = copied.value === what ? '' : copied.value), 1500)
}

const steps: ApplicationStatus[] = ['saved', 'prepared', 'reviewed', 'submitted']
const stepIndex = computed(() => {
  const s = app.value?.status
  return s ? (isSent({ status: s }) ? 3 : steps.indexOf(s)) : -1
})

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '')
</script>

<template>
  <div class="space-y-6">
    <RouterLink to="/applications" class="link text-sm">← Applications</RouterLink>

    <p v-if="loading" class="text-sm text-fg-subtle">Loading…</p>
    <div v-else-if="!entry || !app || !job" class="card text-sm">Application not found.</div>

    <template v-else>
      <!-- Header -->
      <section class="card">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h1 class="page-title">{{ job.title }}</h1>
            <p class="mt-1 text-sm text-fg-subtle">
              {{ job.company || 'Unknown company' }} · {{ job.location || 'Location not given' }}
            </p>
            <RouterLink
              :to="`/jobs/${encodeURIComponent(job.id)}/fixes`"
              class="link mt-1 inline-block text-sm"
              >Fix suggestions →</RouterLink
            >
          </div>
          <div class="flex shrink-0 flex-col items-end gap-1">
            <span :class="['badge sm:text-sm', STATUS_CLASS[app.status]]">
              {{ STATUS_LABEL[app.status] }}
            </span>
            <span v-if="entry.local" class="text-xs text-fg-faint">On this device only</span>
          </div>
        </div>
        <p v-if="isExpired(job) && !locked" class="alert-error mt-4">
          This posting closed on {{ fmt(job.expiresAt) }}. It may no longer accept applications.
        </p>

        <!-- Progress -->
        <ol class="mt-6 flex items-center">
          <li
            v-for="(s, i) in steps"
            :key="s"
            class="flex items-center"
            :class="i < steps.length - 1 ? 'flex-1' : ''"
          >
            <div class="flex flex-col items-center gap-1.5 sm:flex-row sm:gap-2">
              <span
                class="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                :class="
                  i < stepIndex
                    ? 'bg-brand-600 text-white'
                    : i === stepIndex
                      ? 'bg-brand-500/10 text-accent ring-2 ring-brand-600'
                      : 'bg-surface-2 text-fg-faint'
                "
                >{{ i < stepIndex ? '✓' : i + 1 }}</span
              >
              <span
                class="text-[11px] sm:text-sm"
                :class="i <= stepIndex ? 'font-medium text-fg' : 'text-fg-faint'"
                >{{ STATUS_LABEL[s] }}</span
              >
            </div>
            <span
              v-if="i < steps.length - 1"
              class="mx-2 mb-5 h-0.5 flex-1 rounded sm:mx-3 sm:mb-0"
              :class="i < stepIndex ? 'bg-brand-600' : 'bg-line'"
            />
          </li>
        </ol>
      </section>

      <p v-if="error" class="alert-error">{{ error }}</p>

      <!-- Step 1: Prepare -->
      <section class="card space-y-6">
        <div class="flex items-center justify-between">
          <h2 class="card-title flex items-center gap-2">
            <span
              class="flex size-6 items-center justify-center rounded-full bg-brand-500/20 text-xs font-semibold text-accent"
              >1</span
            >
            Prepare
          </h2>
          <span v-if="locked" class="badge bg-surface-2 text-fg-subtle"
            >🔒 Locked after submitting</span
          >
        </div>

        <!-- Resume -->
        <div>
          <label class="field-label" for="send-resume">Resume to send</label>
          <div class="actions">
            <select
              id="send-resume"
              v-model="draft.resumeId"
              class="input w-full basis-full sm:w-auto sm:min-w-56 sm:basis-auto"
              :disabled="locked"
            >
              <option v-if="!selectedResume" :value="draft.resumeId">(resume not found)</option>
              <option v-for="r in resumes" :key="r.id" :value="r.id">{{ r.label }}</option>
            </select>
            <button class="btn-secondary btn-sm" @click="showResume = !showResume">
              {{ showResume ? 'Hide preview' : 'Preview' }}
            </button>
            <button
              v-if="resumeText"
              class="btn-secondary btn-sm"
              @click="copy(resumeText, 'resume')"
            >
              {{ copied === 'resume' ? 'Copied ✓' : 'Copy as text' }}
            </button>
            <button
              v-if="selectedResume"
              class="btn-secondary btn-sm"
              :disabled="pdf.busy.value"
              @click="pdf.download(selectedResume)"
            >
              {{ pdf.busy.value ? 'Creating PDF…' : 'Download PDF' }}
            </button>
          </div>
          <p v-if="pdf.error.value" class="alert-error mt-3">{{ pdf.error.value }}</p>
          <pre
            v-if="showResume"
            class="mt-3 max-h-80 overflow-auto rounded-lg border border-line bg-surface-2 p-4 text-xs leading-relaxed whitespace-pre-wrap text-fg-muted"
            >{{ resumeText || 'Resume not available.' }}</pre>
        </div>

        <!-- Cover letter -->
        <div>
          <div class="mb-1.5 flex items-center justify-between">
            <label class="field-label mb-0" for="letter">
              Cover letter <span class="font-normal text-fg-faint">(optional)</span>
            </label>
            <button
              v-if="draft.coverLetter"
              class="btn-ghost btn-sm -my-1 -mr-2 text-accent"
              @click="copy(draft.coverLetter, 'letter')"
            >
              {{ copied === 'letter' ? 'Copied ✓' : 'Copy' }}
            </button>
          </div>
          <textarea
            id="letter"
            v-model="draft.coverLetter"
            rows="8"
            class="input leading-relaxed"
            :disabled="locked"
            placeholder="Write one here, or generate it on the job's fix suggestions page."
          />
        </div>

        <!-- Answers -->
        <div>
          <p class="field-label">Answers for the application form</p>
          <p v-if="!draft.answers.length" class="mb-3 text-sm text-fg-subtle">
            No questions yet. Add the ones the employer's form asks.
          </p>
          <div
            v-for="(a, i) in draft.answers"
            :key="i"
            class="mb-3 rounded-lg border border-line bg-surface-2/50 p-3"
          >
            <input
              v-model="a.question"
              class="input font-medium"
              placeholder="Question"
              :aria-label="`Question ${i + 1}`"
              :disabled="locked"
            />
            <textarea
              v-model="a.answer"
              rows="2"
              class="input mt-2 field-sizing-content"
              placeholder="Your answer"
              :aria-label="`Answer ${i + 1}`"
              :disabled="locked"
            />
            <div class="mt-2 flex justify-end gap-1">
              <button class="btn-ghost btn-sm" @click="copy(a.answer, `answer-${i}`)">
                {{ copied === `answer-${i}` ? 'Copied ✓' : 'Copy answer' }}
              </button>
              <button v-if="!locked" class="btn-danger btn-sm" @click="draft.answers.splice(i, 1)">
                Remove
              </button>
            </div>
          </div>
          <div v-if="!locked" class="actions">
            <button
              class="btn-secondary btn-sm"
              @click="draft.answers.push({ question: '', answer: '' })"
            >
              + Add question
            </button>
            <button class="btn-secondary btn-sm" @click="addCommonQuestions">
              + Add common questions
            </button>
          </div>
        </div>

        <div v-if="!locked" class="actions border-t border-line pt-5 sm:gap-3">
          <button
            class="btn-primary"
            :disabled="busy || (!dirty && app.status !== 'saved')"
            @click="savePkg"
          >
            Save package
          </button>
          <button v-if="dirty" class="btn-ghost" :disabled="busy" @click="resetDraft">
            Discard changes
          </button>
          <span
            v-if="dirty && app.status === 'reviewed'"
            class="basis-full text-sm text-amber-fg sm:basis-auto"
          >
            Saving changes means you'll need to review again.
          </span>
        </div>
      </section>

      <!-- Step 2: Review -->
      <section class="card space-y-4" :class="app.status === 'saved' ? 'opacity-60' : ''">
        <h2 class="card-title flex items-center gap-2">
          <span
            class="flex size-6 items-center justify-center rounded-full bg-brand-500/20 text-xs font-semibold text-accent"
            >2</span
          >
          Review
        </h2>
        <p v-if="app.status === 'saved'" class="text-sm text-fg-subtle">Save the package first.</p>

        <template v-else-if="app.status === 'prepared'">
          <ul v-if="warnings.length" class="alert-warn space-y-1">
            <li v-for="w in warnings" :key="w">⚠ {{ w }}</li>
          </ul>
          <p class="text-sm text-fg-muted">
            Read the resume preview, cover letter and every answer above. Once you confirm, you can
            open the employer's page to apply.
          </p>
          <label
            class="flex items-start gap-3 rounded-lg border p-4 text-sm transition-colors"
            :class="ticked ? 'border-brand-400/40 bg-brand-500/10' : 'border-line'"
          >
            <input v-model="ticked" type="checkbox" class="mt-0.5" :disabled="dirty" />
            <span class="text-fg">
              <span class="font-medium">I've reviewed this.</span> The resume, cover letter and
              answers are accurate and ready to send.
            </span>
          </label>
          <div class="actions sm:gap-3">
            <button class="btn-primary" :disabled="busy || !ticked || dirty" @click="confirm">
              Confirm review
            </button>
            <p v-if="dirty" class="basis-full text-xs text-fg-subtle sm:basis-auto">
              Save or discard your changes first.
            </p>
          </div>
        </template>

        <p v-else class="alert-success">✓ Reviewed {{ fmt(app.reviewedAt) }}</p>
      </section>

      <!-- Step 3: Submit -->
      <section class="card space-y-4" :class="!app.reviewedAt ? 'opacity-60' : ''">
        <h2 class="card-title flex items-center gap-2">
          <span
            class="flex size-6 items-center justify-center rounded-full bg-brand-500/20 text-xs font-semibold text-accent"
            >3</span
          >
          Submit on the employer's site
        </h2>
        <p v-if="!app.reviewedAt" class="text-sm text-fg-subtle">Confirm your review first.</p>

        <template v-else-if="app.status === 'reviewed'">
          <p class="text-sm text-fg-muted">
            Dossier doesn't submit for you. Open the employer's application page, use the copy
            buttons above to fill in the form, then come back and confirm you submitted it.
          </p>
          <div class="actions sm:gap-3">
            <button class="btn-primary" :disabled="!job.applyUrl" @click="openApplicationPage">
              Open application page ↗
            </button>
            <button
              v-if="openedFor === props.id"
              class="btn-secondary"
              :disabled="busy"
              @click="confirmSubmitted"
            >
              Yes, I submitted it
            </button>
          </div>
          <p v-if="!job.applyUrl" class="alert-error">This job has no application link.</p>
        </template>

        <template v-else-if="locked">
          <p class="alert-success">✓ Submitted {{ fmt(app.submittedAt) }}</p>
          <div
            class="flex flex-col gap-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-4"
          >
            <label class="flex items-center gap-2 text-fg-muted" for="outcome">
              Outcome
              <select
                id="outcome"
                :value="app.status"
                class="input w-auto flex-1 sm:flex-none sm:py-1.5"
                :disabled="busy"
                @change="
                  changeOutcome(
                    ($event.target as HTMLSelectElement).value as
                      'submitted' | 'interview' | 'rejected',
                  )
                "
              >
                <option value="submitted">Waiting to hear back</option>
                <option value="interview">Interview</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
            <a
              v-if="job.applyUrl"
              :href="job.applyUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="link"
              >Open application page again ↗</a
            >
            <button
              v-if="app.status === 'submitted'"
              class="btn-ghost btn-sm -ml-3 self-start sm:ml-0 sm:self-auto"
              :disabled="busy"
              @click="undo"
            >
              I didn't actually submit it
            </button>
          </div>
        </template>
      </section>

      <!-- Notes -->
      <section class="card">
        <label class="card-title mb-3 block" for="notes">Notes</label>
        <textarea
          id="notes"
          v-model="notes"
          rows="3"
          class="input"
          placeholder="Contacts, deadlines, interview dates…"
          @blur="saveNotes"
        />
      </section>

      <div class="flex justify-end">
        <button class="btn-danger btn-sm" :disabled="busy" @click="remove">
          Delete application
        </button>
      </div>
    </template>
  </div>
</template>
