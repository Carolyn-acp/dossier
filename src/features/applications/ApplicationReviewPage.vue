<script setup lang="ts">
// Feature 4: prepare one application, review it, then open the employer's page.
// Nothing is ever submitted automatically: the user ticks "I've reviewed this", confirms, and
// only then can open the apply link, which records the application as Submitted.
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import type { ApplicationStatus, ParsedResume } from '@/types/schemas'
import { errorMessage, listResumes } from '@/features/fixes/data'
import { resumeToText } from '@/features/fixes/tailor'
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

function openAndSubmit() {
  if (!job.value?.applyUrl) return
  // Open synchronously in the click handler so popup blockers allow it.
  window.open(job.value.applyUrl, '_blank', 'noopener,noreferrer')
  run(async () => {
    await store.update(props.id, markSubmitted(app.value!, now()))
  })
}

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
    <RouterLink to="/applications" class="text-sm text-gray-600 underline"
      >← Applications</RouterLink
    >

    <p v-if="loading" class="text-sm text-gray-500">Loading…</p>
    <div v-else-if="!entry || !app || !job" class="rounded border bg-white p-4 text-sm">
      Application not found.
    </div>

    <template v-else>
      <!-- Header -->
      <section class="rounded border bg-white p-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 class="text-xl font-semibold">{{ job.title }}</h1>
            <div class="text-sm text-gray-500">
              {{ job.company || 'Unknown company' }} · {{ job.location || 'Location not given' }}
            </div>
            <RouterLink
              :to="`/jobs/${encodeURIComponent(job.id)}/fixes`"
              class="mr-3 text-sm underline"
              >Fix suggestions</RouterLink
            >
          </div>
          <div class="text-right">
            <span :class="['rounded px-2 py-0.5 text-sm', STATUS_CLASS[app.status]]">
              {{ STATUS_LABEL[app.status] }}
            </span>
            <div v-if="entry.local" class="mt-1 text-xs text-gray-500">On this device only</div>
          </div>
        </div>
        <p v-if="isExpired(job) && !locked" class="mt-3 rounded bg-red-50 p-2 text-sm text-red-800">
          This posting closed on {{ fmt(job.expiresAt) }}. It may no longer accept applications.
        </p>

        <!-- Progress -->
        <ol class="mt-4 flex items-center gap-2 text-xs">
          <li v-for="(s, i) in steps" :key="s" class="flex items-center gap-2">
            <span
              class="rounded-full px-2 py-0.5"
              :class="
                i < stepIndex
                  ? 'bg-gray-900 text-white'
                  : i === stepIndex
                    ? 'border border-gray-900 font-medium'
                    : 'text-gray-400'
              "
              >{{ i + 1 }}. {{ STATUS_LABEL[s] }}</span
            >
            <span v-if="i < steps.length - 1" class="text-gray-300">→</span>
          </li>
        </ol>
      </section>

      <p v-if="error" class="rounded bg-red-50 p-3 text-sm text-red-800">{{ error }}</p>

      <!-- Step 1: Prepare -->
      <section class="space-y-5 rounded border bg-white p-4">
        <div class="flex items-baseline justify-between">
          <h2 class="font-medium">1. Prepare</h2>
          <span v-if="locked" class="text-xs text-gray-500">Locked after submitting</span>
        </div>

        <!-- Resume -->
        <div>
          <label class="mb-1 block text-sm text-gray-600">Resume to send</label>
          <div class="flex flex-wrap items-center gap-2">
            <select
              v-model="draft.resumeId"
              class="rounded border px-2 py-1 text-sm"
              :disabled="locked"
            >
              <option v-if="!selectedResume" :value="draft.resumeId">(resume not found)</option>
              <option v-for="r in resumes" :key="r.id" :value="r.id">{{ r.label }}</option>
            </select>
            <button class="rounded border px-2 py-1 text-sm" @click="showResume = !showResume">
              {{ showResume ? 'Hide' : 'Preview' }}
            </button>
            <button
              v-if="resumeText"
              class="rounded border px-2 py-1 text-sm"
              @click="copy(resumeText, 'resume')"
            >
              {{ copied === 'resume' ? 'Copied' : 'Copy as text' }}
            </button>
          </div>
          <pre
            v-if="showResume"
            class="mt-2 max-h-80 overflow-auto rounded bg-gray-50 p-3 text-xs whitespace-pre-wrap"
            >{{ resumeText || 'Resume not available.' }}</pre>
        </div>

        <!-- Cover letter -->
        <div>
          <div class="mb-1 flex items-baseline justify-between">
            <label class="text-sm text-gray-600">Cover letter (optional)</label>
            <button
              v-if="draft.coverLetter"
              class="text-xs underline"
              @click="copy(draft.coverLetter, 'letter')"
            >
              {{ copied === 'letter' ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <textarea
            v-model="draft.coverLetter"
            rows="8"
            class="w-full rounded border p-2 text-sm disabled:bg-gray-50"
            :disabled="locked"
            placeholder="Write one here, or generate it on the job's fix suggestions page."
          />
        </div>

        <!-- Answers -->
        <div>
          <label class="mb-1 block text-sm text-gray-600">Answers for the application form</label>
          <div v-for="(a, i) in draft.answers" :key="i" class="mb-3 rounded border p-3">
            <div class="flex gap-2">
              <input
                v-model="a.question"
                class="flex-1 rounded border px-2 py-1 text-sm font-medium disabled:bg-gray-50"
                placeholder="Question"
                :disabled="locked"
              />
              <button class="text-xs underline" @click="copy(a.answer, `answer-${i}`)">
                {{ copied === `answer-${i}` ? 'Copied' : 'Copy' }}
              </button>
              <button
                v-if="!locked"
                class="text-xs text-red-700 underline"
                @click="draft.answers.splice(i, 1)"
              >
                Remove
              </button>
            </div>
            <textarea
              v-model="a.answer"
              rows="2"
              class="mt-2 w-full rounded border px-2 py-1 text-sm disabled:bg-gray-50"
              placeholder="Your answer"
              :disabled="locked"
            />
          </div>
          <div v-if="!locked" class="flex gap-3 text-sm">
            <button
              class="rounded border px-2 py-1"
              @click="draft.answers.push({ question: '', answer: '' })"
            >
              Add question
            </button>
            <button class="rounded border px-2 py-1" @click="addCommonQuestions">
              Add common questions
            </button>
          </div>
        </div>

        <div v-if="!locked" class="flex flex-wrap items-center gap-3 border-t pt-4">
          <button
            class="rounded bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            :disabled="busy || (!dirty && app.status !== 'saved')"
            @click="savePkg"
          >
            Save package
          </button>
          <button v-if="dirty" class="text-sm underline" :disabled="busy" @click="resetDraft">
            Discard changes
          </button>
          <span v-if="dirty && app.status === 'reviewed'" class="text-sm text-amber-800">
            Saving changes means you'll need to review again.
          </span>
        </div>
      </section>

      <!-- Step 2: Review -->
      <section
        class="space-y-3 rounded border bg-white p-4"
        :class="app.status === 'saved' ? 'opacity-60' : ''"
      >
        <h2 class="font-medium">2. Review</h2>
        <p v-if="app.status === 'saved'" class="text-sm text-gray-500">Save the package first.</p>

        <template v-else-if="app.status === 'prepared'">
          <ul
            v-if="warnings.length"
            class="space-y-1 rounded bg-amber-50 p-3 text-sm text-amber-900"
          >
            <li v-for="w in warnings" :key="w">⚠ {{ w }}</li>
          </ul>
          <p class="text-sm text-gray-600">
            Read the resume preview, cover letter and every answer above. Once you confirm, you can
            open the employer's page to apply.
          </p>
          <label class="flex items-start gap-2 text-sm">
            <input v-model="ticked" type="checkbox" class="mt-0.5" :disabled="dirty" />
            <span>
              I've reviewed this. The resume, cover letter and answers are accurate and ready to
              send.
            </span>
          </label>
          <button
            class="rounded bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            :disabled="busy || !ticked || dirty"
            @click="confirm"
          >
            Confirm review
          </button>
          <p v-if="dirty" class="text-xs text-gray-500">Save or discard your changes first.</p>
        </template>

        <p v-else class="text-sm text-green-800">✓ Reviewed {{ fmt(app.reviewedAt) }}</p>
      </section>

      <!-- Step 3: Submit -->
      <section
        class="space-y-3 rounded border bg-white p-4"
        :class="!app.reviewedAt ? 'opacity-60' : ''"
      >
        <h2 class="font-medium">3. Submit on the employer's site</h2>
        <p v-if="!app.reviewedAt" class="text-sm text-gray-500">Confirm your review first.</p>

        <template v-else-if="app.status === 'reviewed'">
          <p class="text-sm text-gray-600">
            Dossier doesn't submit for you. This opens the employer's application page in a new tab
            and marks this application Submitted. Use the copy buttons above to fill in the form.
          </p>
          <button
            class="rounded bg-green-700 px-4 py-2 text-sm text-white disabled:opacity-50"
            :disabled="busy || !job.applyUrl"
            @click="openAndSubmit"
          >
            Open application page &amp; mark submitted
          </button>
          <p v-if="!job.applyUrl" class="text-sm text-red-700">This job has no application link.</p>
        </template>

        <template v-else-if="locked">
          <p class="text-sm text-green-800">✓ Submitted {{ fmt(app.submittedAt) }}</p>
          <div class="flex flex-wrap items-center gap-3 text-sm">
            <a
              v-if="job.applyUrl"
              :href="job.applyUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="underline"
              >Open application page again</a
            >
            <label class="flex items-center gap-2">
              Outcome
              <select
                :value="app.status"
                class="rounded border px-2 py-1"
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
            <button
              v-if="app.status === 'submitted'"
              class="text-gray-600 underline"
              :disabled="busy"
              @click="undo"
            >
              I didn't actually submit it
            </button>
          </div>
        </template>
      </section>

      <!-- Notes -->
      <section class="rounded border bg-white p-4">
        <label class="mb-1 block font-medium">Notes</label>
        <textarea
          v-model="notes"
          rows="3"
          class="w-full rounded border p-2 text-sm"
          placeholder="Contacts, deadlines, interview dates…"
          @blur="saveNotes"
        />
      </section>

      <button class="text-sm text-red-700 underline" :disabled="busy" @click="remove">
        Delete application
      </button>
    </template>
  </div>
</template>
