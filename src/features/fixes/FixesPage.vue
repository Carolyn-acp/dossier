<script setup lang="ts">
// Feature 3: compare the chosen resume with one job, show missing keywords and bullet
// rewrites, and optionally save a tailored resume copy and a cover letter.
import { computed, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { generateCoverLetter, generateFixes, type GeneratedFixes } from '@/lib/api'
import {
  mockJob,
  mockResume,
  type FixSuggestion,
  type Job,
  type ParsedResume,
} from '@/types/schemas'
import {
  errorMessage,
  getStoredJob,
  isUuid,
  latestFixes,
  listResumes,
  saveCoverLetter,
  saveTailoredResume,
} from './data'
import { useApplicationsStore } from '@/features/applications/store'
import { suggestedAnswers } from '@/features/applications/status'
import { useFixesStore } from './store'
import { applyRewrites, resumeToText, rewriteKey } from './tailor'

type BulletRewrite = FixSuggestion['bulletRewrites'][number]

const props = defineProps<{ jobId: string }>()
const store = useFixesStore()

// ---------- loading the job and resumes ----------

const job = ref<Job | null>(null)
const resumes = ref<ParsedResume[]>([])
const selectedResumeId = ref('')
const usingMockResume = ref(false)
const pageLoading = ref(true)
const pageError = ref('')

const resume = computed(() => resumes.value.find((r) => r.id === selectedResumeId.value) ?? null)
const resumeStored = computed(() => !!resume.value && isUuid(resume.value.id))
const jobStored = computed(() => !!job.value && isUuid(job.value.id))

async function loadPage() {
  pageLoading.value = true
  pageError.value = ''
  fixes.value = null
  try {
    const [stored, list] = await Promise.all([
      getStoredJob(props.jobId).catch(() => null),
      listResumes().catch(() => [] as ParsedResume[]),
    ])
    job.value = stored ?? store.getJob(props.jobId) ?? (props.jobId === mockJob.id ? mockJob : null)

    usingMockResume.value = list.length === 0
    resumes.value = usingMockResume.value ? [mockResume] : list
    // Default to the newest base resume (not a tailored copy).
    const first = resumes.value.find((r) => r.baseResumeId === null) ?? resumes.value[0]
    selectedResumeId.value = first?.id ?? ''
  } catch (err) {
    pageError.value = errorMessage(err)
  } finally {
    pageLoading.value = false
  }
}

// ---------- suggestions ----------

const fixes = ref<GeneratedFixes | null>(null)
const accepted = ref(new Set<string>())
const includeCoverLetter = ref(false)
const generating = ref(false)
const error = ref('')

function showFixes(result: GeneratedFixes | null) {
  fixes.value = result ? JSON.parse(JSON.stringify(result)) : null // editable copy
  accepted.value = new Set(result?.bulletRewrites.map(rewriteKey) ?? [])
  tailoredSaved.value = null
  showPreview.value = false
}

// When the resume or job changes, show any earlier result instead of calling the LLM again.
watch([resume, job], async ([r, j]) => {
  error.value = ''
  if (!r || !j) return showFixes(null)
  const cached = store.getResult(r.id, j.id)
  if (cached) return showFixes(cached)
  showFixes(await latestFixes(r.id, j.id).catch(() => null))
})

async function generate() {
  if (!resume.value || !job.value) return
  generating.value = true
  error.value = ''
  try {
    const result = await generateFixes(resume.value.id, job.value.id, {
      coverLetter: includeCoverLetter.value,
      resume: resumeStored.value ? undefined : resume.value,
      job: jobStored.value ? undefined : job.value,
    })
    store.setResult(job.value, result)
    showFixes(result)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    generating.value = false
  }
}

const importanceClass: Record<string, string> = {
  high: 'bg-red-100 text-red-800',
  medium: 'bg-amber-100 text-amber-800',
  low: 'bg-gray-100 text-gray-700',
}

/** Rewrites grouped under their experience / project heading, in resume order. */
const rewriteGroups = computed(() => {
  const r = resume.value
  if (!fixes.value || !r) return []
  const groups = new Map<string, { id: string; heading: string; items: BulletRewrite[] }>()
  const sorted = [...fixes.value.bulletRewrites].sort(
    (a, b) =>
      a.section.localeCompare(b.section) ||
      a.itemIndex - b.itemIndex ||
      a.bulletIndex - b.bulletIndex,
  )
  for (const rw of sorted) {
    const id = `${rw.section}:${rw.itemIndex}`
    if (!groups.has(id)) {
      const heading =
        rw.section === 'experience'
          ? (() => {
              const e = r.experience[rw.itemIndex]
              return e ? `${e.title} — ${e.company}` : 'Experience'
            })()
          : (r.projects[rw.itemIndex]?.name ?? 'Project')
      groups.set(id, { id, heading, items: [] })
    }
    groups.get(id)!.items.push(rw)
  }
  return [...groups.values()]
})

function toggle(rw: BulletRewrite) {
  const key = rewriteKey(rw)
  if (accepted.value.has(key)) accepted.value.delete(key)
  else accepted.value.add(key)
}

// ---------- tailored resume ----------

const tailoredSaved = ref<ParsedResume | null>(null)
const savingTailored = ref(false)
const showPreview = ref(false)

const acceptedRewrites = computed(
  () => fixes.value?.bulletRewrites.filter((rw) => accepted.value.has(rewriteKey(rw))) ?? [],
)

const tailored = computed(() =>
  resume.value && job.value ? applyRewrites(resume.value, job.value, acceptedRewrites.value) : null,
)

async function saveTailored() {
  if (!tailored.value || !fixes.value) return
  savingTailored.value = true
  error.value = ''
  try {
    tailoredSaved.value = await saveTailoredResume(tailored.value.resume, fixes.value.id)
    fixes.value.tailoredResumeId = tailoredSaved.value.id
    resumes.value = [tailoredSaved.value, ...resumes.value]
  } catch (err) {
    error.value = `Could not save the tailored resume: ${errorMessage(err)}`
  } finally {
    savingTailored.value = false
  }
}

// ---------- cover letter ----------

const writingLetter = ref(false)

async function writeCoverLetter() {
  if (!resume.value || !job.value || !fixes.value) return
  writingLetter.value = true
  error.value = ''
  try {
    const { coverLetter } = await generateCoverLetter(resume.value.id, job.value.id, {
      resume: resumeStored.value ? undefined : resume.value,
      job: jobStored.value ? undefined : job.value,
    })
    fixes.value.coverLetter = coverLetter
    if (fixes.value.id) await saveCoverLetter(fixes.value.id, coverLetter)
    store.setResult(job.value, fixes.value)
  } catch (err) {
    error.value = `Could not write the cover letter: ${errorMessage(err)}`
  } finally {
    writingLetter.value = false
  }
}

async function saveLetterEdits() {
  if (!fixes.value?.id || fixes.value.coverLetter === undefined) return
  try {
    await saveCoverLetter(fixes.value.id, fixes.value.coverLetter)
  } catch (err) {
    error.value = `Could not save the cover letter: ${errorMessage(err)}`
  }
}

// ---------- hand-off to feature 4 (application review) ----------

const applications = useApplicationsStore()
const router = useRouter()
const preparing = ref(false)

/**
 * The resume the application will send: the saved tailored copy, else an unsaved tailored copy
 * when the base resume isn't stored (sample data), else the selected resume as it is.
 */
const resumeToSend = computed<ParsedResume | null>(() => {
  if (tailoredSaved.value) return tailoredSaved.value
  if (!resumeStored.value && tailored.value && acceptedRewrites.value.length && job.value) {
    return { ...tailored.value.resume, id: `local-tailored-${resume.value!.id}-${job.value.id}` }
  }
  return resume.value
})

async function prepareApplication() {
  if (!job.value || !resumeToSend.value) return
  preparing.value = true
  error.value = ''
  try {
    await applications.load()
    const existing = applications.findByJob(job.value.id)
    const entry =
      existing ??
      (await applications.create({
        job: job.value,
        resume: resumeToSend.value,
        prepared: {
          coverLetter: fixes.value?.coverLetter,
          answers: suggestedAnswers(resumeToSend.value, job.value),
        },
      }))
    await router.push(`/applications/${entry.app.id}`)
  } catch (err) {
    error.value = `Could not prepare the application: ${errorMessage(err)}`
  } finally {
    preparing.value = false
  }
}

// Start loading only after every ref above exists (the watcher runs immediately).
watch(() => props.jobId, loadPage, { immediate: true })

// ---------- utils ----------

const copied = ref('')
async function copy(text: string, what: string) {
  await navigator.clipboard.writeText(text)
  copied.value = what
  setTimeout(() => (copied.value = copied.value === what ? '' : copied.value), 1500)
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-baseline justify-between gap-4">
      <h1 class="text-2xl font-semibold">Fix suggestions</h1>
      <RouterLink to="/fixes" class="text-sm text-gray-600 underline hover:text-gray-900">
        Summary across jobs
      </RouterLink>
    </div>

    <p v-if="pageLoading" class="text-sm text-gray-500">Loading…</p>
    <p v-else-if="pageError" class="rounded bg-red-50 p-3 text-sm text-red-800">{{ pageError }}</p>

    <div v-else-if="!job" class="rounded border bg-white p-4 text-sm">
      This job isn't available any more (search results are kept only until the page reloads).
      <RouterLink to="/jobs" class="underline">Back to jobs</RouterLink>
    </div>

    <template v-else>
      <!-- Job + resume picker -->
      <section class="rounded border bg-white p-4">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div class="font-medium">{{ job.title }}</div>
            <div class="text-sm text-gray-500">
              {{ job.company || 'Unknown company' }} · {{ job.location || 'Location not given' }}
            </div>
            <a
              v-if="job.applyUrl"
              :href="job.applyUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="text-sm underline"
              >View posting</a
            >
          </div>
          <label class="text-sm">
            <span class="mb-1 block text-gray-500">Resume</span>
            <select v-model="selectedResumeId" class="rounded border px-2 py-1">
              <option v-for="r in resumes" :key="r.id" :value="r.id">
                {{ r.label }}{{ usingMockResume ? ' (sample)' : '' }}
              </option>
            </select>
          </label>
        </div>

        <p
          v-if="usingMockResume || !jobStored"
          class="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-900"
        >
          <template v-if="usingMockResume"
            >No saved resumes yet, so the sample resume is used.
          </template>
          <template v-if="!jobStored">This job isn't stored in the database yet. </template>
          Suggestions work, but they won't be saved.
        </p>

        <div class="mt-4 flex flex-wrap items-center gap-4">
          <button
            class="rounded bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            :disabled="generating || !resume"
            @click="generate"
          >
            {{ generating ? 'Analysing…' : fixes ? 'Regenerate suggestions' : 'Suggest fixes' }}
          </button>
          <label class="flex items-center gap-2 text-sm">
            <input v-model="includeCoverLetter" type="checkbox" :disabled="generating" />
            Also write a cover letter
          </label>
          <span v-if="generating" class="text-xs text-gray-500">This can take up to a minute.</span>
        </div>
      </section>

      <p v-if="error" class="rounded bg-red-50 p-3 text-sm text-red-800">{{ error }}</p>

      <template v-if="fixes">
        <!-- Overall -->
        <section v-if="fixes.overallNote" class="rounded border-l-4 border-gray-900 bg-white p-4">
          <p class="text-sm">{{ fixes.overallNote }}</p>
          <p class="mt-1 text-xs text-gray-400">
            Generated {{ new Date(fixes.createdAt).toLocaleString()
            }}{{ fixes.id ? '' : ' · not saved' }}
          </p>
        </section>

        <!-- Missing keywords -->
        <section class="rounded border bg-white p-4">
          <h2 class="mb-3 font-medium">Missing keywords ({{ fixes.missingKeywords.length }})</h2>
          <p v-if="!fixes.missingKeywords.length" class="text-sm text-gray-500">
            Nothing important is missing.
          </p>
          <ul class="space-y-2">
            <li v-for="k in fixes.missingKeywords" :key="k.keyword" class="text-sm">
              <span class="font-medium">{{ k.keyword }}</span>
              <span :class="['ml-2 rounded px-1.5 py-0.5 text-xs', importanceClass[k.importance]]">
                {{ k.importance }}
              </span>
              <p v-if="k.tip" class="text-gray-600">{{ k.tip }}</p>
            </li>
          </ul>
        </section>

        <!-- Bullet rewrites -->
        <section class="rounded border bg-white p-4">
          <h2 class="mb-1 font-medium">Bullet rewrites ({{ fixes.bulletRewrites.length }})</h2>
          <p class="mb-3 text-xs text-gray-500">
            Tick the ones you want in your tailored resume. You can edit the suggested text. Fill in
            any [placeholders] with real numbers or remove them.
          </p>
          <p v-if="!fixes.bulletRewrites.length" class="text-sm text-gray-500">
            No rewrites suggested for this job.
          </p>
          <div v-for="group in rewriteGroups" :key="group.id" class="mb-4 last:mb-0">
            <h3 class="mb-2 text-sm font-medium text-gray-700">{{ group.heading }}</h3>
            <div
              v-for="rw in group.items"
              :key="rewriteKey(rw)"
              class="mb-3 rounded border p-3"
              :class="accepted.has(rewriteKey(rw)) ? 'border-green-300 bg-green-50/40' : ''"
            >
              <label class="flex items-start gap-2">
                <input
                  type="checkbox"
                  class="mt-1"
                  :checked="accepted.has(rewriteKey(rw))"
                  @change="toggle(rw)"
                />
                <div class="w-full space-y-2 text-sm">
                  <p class="text-gray-500 line-through decoration-gray-300">{{ rw.original }}</p>
                  <textarea
                    v-model="rw.suggested"
                    rows="2"
                    class="w-full rounded border px-2 py-1"
                  />
                  <p v-if="rw.reason" class="text-xs text-gray-500">Why: {{ rw.reason }}</p>
                </div>
              </label>
            </div>
          </div>
        </section>

        <!-- Tailored resume -->
        <section class="rounded border bg-white p-4">
          <h2 class="mb-1 font-medium">Tailored resume</h2>
          <p class="mb-3 text-sm text-gray-600">
            {{ acceptedRewrites.length }} rewrite{{ acceptedRewrites.length === 1 ? '' : 's' }}
            selected. Saving creates a new copy; your original resume is not changed.
          </p>
          <div class="flex flex-wrap items-center gap-3">
            <button
              v-if="resumeStored"
              class="rounded bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
              :disabled="savingTailored || !acceptedRewrites.length || !!tailoredSaved"
              @click="saveTailored"
            >
              {{ tailoredSaved ? 'Saved' : savingTailored ? 'Saving…' : 'Save tailored copy' }}
            </button>
            <button class="rounded border px-3 py-1.5 text-sm" @click="showPreview = !showPreview">
              {{ showPreview ? 'Hide preview' : 'Preview' }}
            </button>
            <button
              v-if="tailored"
              class="rounded border px-3 py-1.5 text-sm"
              @click="copy(resumeToText(tailored.resume), 'resume')"
            >
              {{ copied === 'resume' ? 'Copied' : 'Copy as text' }}
            </button>
            <span v-if="tailoredSaved" class="text-sm text-green-700">
              Saved as “{{ tailoredSaved.label }}”.
            </span>
          </div>
          <pre
            v-if="showPreview && tailored"
            class="mt-3 max-h-96 overflow-auto rounded bg-gray-50 p-3 text-xs whitespace-pre-wrap"
            >{{ resumeToText(tailored.resume) }}</pre>
        </section>

        <!-- Cover letter -->
        <section class="rounded border bg-white p-4">
          <h2 class="mb-3 font-medium">Cover letter</h2>
          <template v-if="fixes.coverLetter !== undefined">
            <textarea
              v-model="fixes.coverLetter"
              rows="14"
              class="w-full rounded border p-2 text-sm"
              @blur="saveLetterEdits"
            />
            <div class="mt-2 flex gap-3">
              <button
                class="rounded border px-3 py-1.5 text-sm"
                @click="copy(fixes.coverLetter ?? '', 'letter')"
              >
                {{ copied === 'letter' ? 'Copied' : 'Copy' }}
              </button>
              <button
                class="rounded border px-3 py-1.5 text-sm disabled:opacity-50"
                :disabled="writingLetter"
                @click="writeCoverLetter"
              >
                {{ writingLetter ? 'Writing…' : 'Rewrite' }}
              </button>
            </div>
          </template>
          <button
            v-else
            class="rounded border px-3 py-1.5 text-sm disabled:opacity-50"
            :disabled="writingLetter"
            @click="writeCoverLetter"
          >
            {{ writingLetter ? 'Writing…' : 'Write a cover letter' }}
          </button>
        </section>

        <!-- Hand-off to feature 4 -->
        <section class="rounded border border-gray-900 bg-white p-4">
          <h2 class="mb-1 font-medium">Next: prepare the application</h2>
          <p class="mb-3 text-sm text-gray-600">
            Sends <span class="font-medium">{{ resumeToSend?.label }}</span
            ><template v-if="fixes.coverLetter"> and the cover letter</template> to the review
            screen. Nothing is submitted until you review it there.
          </p>
          <p
            v-if="resumeStored && acceptedRewrites.length && !tailoredSaved"
            class="mb-3 text-xs text-amber-800"
          >
            Save the tailored copy first if you want to send it instead of your base resume.
          </p>
          <button
            class="rounded bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            :disabled="preparing || !resumeToSend"
            @click="prepareApplication"
          >
            {{ preparing ? 'Preparing…' : 'Prepare application →' }}
          </button>
        </section>
      </template>
    </template>
  </div>
</template>
