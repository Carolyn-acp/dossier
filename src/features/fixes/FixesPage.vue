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
import { useResumePdf } from '@/composables/useResumePdf'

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
  high: 'bg-rose-500/10 text-rose-fg ring-1 ring-rose-500/30',
  medium: 'bg-amber-500/10 text-amber-fg ring-1 ring-amber-500/30',
  low: 'bg-surface-2 text-fg-muted',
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

const pdf = useResumePdf()

const copied = ref('')
async function copy(text: string, what: string) {
  await navigator.clipboard.writeText(text)
  copied.value = what
  setTimeout(() => (copied.value = copied.value === what ? '' : copied.value), 1500)
}
// Keywords that only carry the stock "tagged on this posting" note are shown as compact chips.
const isTagOnly = (tip: string) => tip.startsWith('Tagged as a skill')
const detailedKeywords = computed(
  () => fixes.value?.missingKeywords.filter((k) => !isTagOnly(k.tip)) ?? [],
)
const taggedKeywords = computed(
  () => fixes.value?.missingKeywords.filter((k) => isTagOnly(k.tip)) ?? [],
)
</script>

<template>
  <div class="space-y-6">
    <div class="page-header">
      <div>
        <h1 class="page-title">Fix suggestions</h1>
        <p class="page-subtitle">See what this job wants that your resume doesn't show yet.</p>
      </div>
      <RouterLink to="/fixes" class="link text-sm">Summary across jobs →</RouterLink>
    </div>

    <p v-if="pageLoading" class="text-sm text-fg-subtle">Loading…</p>
    <p v-else-if="pageError" class="alert-error">{{ pageError }}</p>

    <div v-else-if="!job" class="card text-sm">
      This job isn't available any more (search results are kept only until the page reloads).
      <RouterLink to="/jobs" class="link">Back to jobs</RouterLink>
    </div>

    <template v-else>
      <!-- Job + resume picker -->
      <section class="card">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0">
            <h2 class="text-lg font-semibold text-fg">{{ job.title }}</h2>
            <p class="text-sm text-fg-subtle">
              {{ job.company || 'Unknown company' }} · {{ job.location || 'Location not given' }}
            </p>
            <a
              v-if="job.applyUrl"
              :href="job.applyUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="link mt-1 inline-block text-sm"
              >View posting ↗</a
            >
          </div>
          <div class="w-full sm:w-64">
            <label class="field-label" for="fix-resume">Resume</label>
            <select id="fix-resume" v-model="selectedResumeId" class="input">
              <option v-for="r in resumes" :key="r.id" :value="r.id">
                {{ r.label }}{{ usingMockResume ? ' (sample)' : '' }}
              </option>
            </select>
          </div>
        </div>

        <p v-if="usingMockResume || !jobStored" class="alert-warn mt-4 text-xs">
          <template v-if="usingMockResume"
            >No saved resumes yet, so the sample resume is used.
          </template>
          <template v-if="!jobStored">This job isn't stored in the database yet. </template>
          Suggestions work, but they won't be saved.
        </p>

        <div
          class="mt-5 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4"
        >
          <button class="btn-primary" :disabled="generating || !resume" @click="generate">
            <span
              v-if="generating"
              class="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
            />
            {{ generating ? 'Analysing…' : fixes ? 'Regenerate suggestions' : 'Suggest fixes' }}
          </button>
          <label class="flex items-center gap-2 py-1 text-sm text-fg-muted">
            <input v-model="includeCoverLetter" type="checkbox" :disabled="generating" />
            Also write a cover letter
          </label>
          <span v-if="generating" class="text-xs text-fg-subtle"
            >This can take up to a minute.</span
          >
        </div>
      </section>

      <p v-if="error" class="alert-error">{{ error }}</p>

      <template v-if="fixes">
        <!-- Overall -->
        <section v-if="fixes.overallNote" class="alert-info flex gap-3 rounded-xl">
          <span class="text-lg leading-none">💡</span>
          <div>
            <p class="text-sm text-fg">{{ fixes.overallNote }}</p>
            <p class="mt-1 text-xs text-accent/70">
              Generated {{ new Date(fixes.createdAt).toLocaleString()
              }}{{ fixes.id ? '' : ' · not saved' }}
            </p>
          </div>
        </section>

        <div class="grid grid-cols-1 gap-6 lg:grid-cols-5">
          <!-- Missing keywords -->
          <section class="card h-fit lg:col-span-2">
            <h2 class="card-title mb-4">
              Missing keywords
              <span class="ml-1 text-sm font-normal text-fg-faint">{{
                fixes.missingKeywords.length
              }}</span>
            </h2>
            <p v-if="!fixes.missingKeywords.length" class="text-sm text-fg-subtle">
              Nothing important is missing.
            </p>
            <ul class="space-y-4">
              <li v-for="k in detailedKeywords" :key="k.keyword">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-sm font-medium text-fg">{{ k.keyword }}</span>
                  <span :class="['badge capitalize', importanceClass[k.importance]]">
                    {{ k.importance }}
                  </span>
                </div>
                <p v-if="k.tip" class="mt-0.5 text-sm text-fg-subtle">{{ k.tip }}</p>
              </li>
            </ul>
            <div v-if="taggedKeywords.length" class="mt-5 border-t border-line pt-4">
              <h3 class="section-label">Also tagged on this posting</h3>
              <p class="mt-1 text-xs text-fg-subtle">
                Add these only if you have really used them.
              </p>
              <div class="mt-2 flex flex-wrap gap-1.5">
                <span
                  v-for="k in taggedKeywords"
                  :key="k.keyword"
                  class="badge bg-surface-2 text-fg-muted"
                  >{{ k.keyword }}</span
                >
              </div>
            </div>
          </section>

          <!-- Bullet rewrites -->
          <section class="card lg:col-span-3">
            <h2 class="card-title">
              Bullet rewrites
              <span class="ml-1 text-sm font-normal text-fg-faint">{{
                fixes.bulletRewrites.length
              }}</span>
            </h2>
            <p class="mt-1 mb-4 text-xs text-fg-subtle">
              Tick the ones you want in your tailored resume and edit freely. Fill in any
              [placeholders] with real numbers or remove them.
            </p>
            <p v-if="!fixes.bulletRewrites.length" class="text-sm text-fg-subtle">
              No rewrites suggested for this job.
            </p>
            <div v-for="group in rewriteGroups" :key="group.id" class="mb-5 last:mb-0">
              <h3 class="section-label mb-2">{{ group.heading }}</h3>
              <div
                v-for="rw in group.items"
                :key="rewriteKey(rw)"
                class="mb-3 rounded-lg border p-3 transition-colors last:mb-0"
                :class="
                  accepted.has(rewriteKey(rw))
                    ? 'border-brand-400/40 bg-brand-500/10'
                    : 'border-line bg-surface'
                "
              >
                <!-- Checkbox sits beside the original only, so the text box gets the full width. -->
                <label class="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    class="mt-0.5 shrink-0"
                    :checked="accepted.has(rewriteKey(rw))"
                    @change="toggle(rw)"
                  />
                  <span class="text-sm text-fg-subtle line-through decoration-fg-faint/70">
                    {{ rw.original }}
                  </span>
                </label>
                <textarea
                  v-model="rw.suggested"
                  rows="3"
                  class="input mt-2.5 field-sizing-content leading-relaxed"
                  :aria-label="`Suggested rewrite for: ${rw.original}`"
                />
                <p v-if="rw.reason" class="mt-2 text-xs text-fg-subtle">
                  <span class="font-medium text-accent">Why:</span> {{ rw.reason }}
                </p>
              </div>
            </div>
          </section>
        </div>

        <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <!-- Tailored resume -->
          <section class="card h-fit">
            <h2 class="card-title">Tailored resume</h2>
            <p class="mt-1 mb-4 text-sm text-fg-subtle">
              {{ acceptedRewrites.length }} rewrite{{ acceptedRewrites.length === 1 ? '' : 's' }}
              selected. Saving creates a new copy; your original resume is not changed.
            </p>
            <div class="actions">
              <button
                v-if="resumeStored"
                class="btn-primary btn-sm"
                :disabled="savingTailored || !acceptedRewrites.length || !!tailoredSaved"
                @click="saveTailored"
              >
                {{ tailoredSaved ? 'Saved ✓' : savingTailored ? 'Saving…' : 'Save tailored copy' }}
              </button>
              <button class="btn-secondary btn-sm" @click="showPreview = !showPreview">
                {{ showPreview ? 'Hide preview' : 'Preview' }}
              </button>
              <button
                v-if="tailored"
                class="btn-secondary btn-sm"
                @click="copy(resumeToText(tailored.resume), 'resume')"
              >
                {{ copied === 'resume' ? 'Copied ✓' : 'Copy as text' }}
              </button>
              <button
                v-if="tailored"
                class="btn-secondary btn-sm"
                :disabled="pdf.busy.value"
                @click="pdf.download(tailored.resume)"
              >
                {{ pdf.busy.value ? 'Creating PDF…' : 'Download PDF' }}
              </button>
            </div>
            <p v-if="pdf.error.value" class="alert-error mt-3">{{ pdf.error.value }}</p>
            <p v-if="tailoredSaved" class="alert-success mt-3">
              Saved as “{{ tailoredSaved.label }}”.
            </p>
            <pre
              v-if="showPreview && tailored"
              class="mt-4 max-h-96 overflow-auto rounded-lg border border-line bg-surface-2 p-4 text-xs leading-relaxed whitespace-pre-wrap text-fg-muted"
              >{{ resumeToText(tailored.resume) }}</pre>
          </section>

          <!-- Cover letter -->
          <section class="card h-fit">
            <h2 class="card-title mb-4">Cover letter</h2>
            <template v-if="fixes.coverLetter !== undefined">
              <textarea
                v-model="fixes.coverLetter"
                rows="12"
                class="input leading-relaxed"
                @blur="saveLetterEdits"
              />
              <div class="actions mt-3">
                <button
                  class="btn-secondary btn-sm"
                  @click="copy(fixes.coverLetter ?? '', 'letter')"
                >
                  {{ copied === 'letter' ? 'Copied ✓' : 'Copy' }}
                </button>
                <button
                  class="btn-secondary btn-sm"
                  :disabled="writingLetter"
                  @click="writeCoverLetter"
                >
                  {{ writingLetter ? 'Writing…' : 'Rewrite' }}
                </button>
              </div>
            </template>
            <template v-else>
              <p class="mb-4 text-sm text-fg-subtle">
                A short letter based on your resume and this posting.
              </p>
              <button
                class="btn-secondary w-full sm:w-auto"
                :disabled="writingLetter"
                @click="writeCoverLetter"
              >
                {{ writingLetter ? 'Writing…' : 'Write a cover letter' }}
              </button>
            </template>
          </section>
        </div>

        <!-- Hand-off to feature 4 -->
        <section
          class="flex flex-col gap-4 rounded-xl border border-brand-500/30 bg-gradient-to-br from-brand-700 to-brand-900 p-4 text-white shadow-lg shadow-brand-950/50 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <div class="max-w-xl">
            <h2 class="font-semibold text-white">Next: prepare the application</h2>
            <p class="mt-1 text-sm text-brand-100">
              Sends <span class="font-medium text-white">{{ resumeToSend?.label }}</span
              ><template v-if="fixes.coverLetter"> and the cover letter</template> to the review
              screen. Nothing is submitted until you review it there.
            </p>
            <p
              v-if="resumeStored && acceptedRewrites.length && !tailoredSaved"
              class="mt-2 text-xs text-brand-100"
            >
              Save the tailored copy first if you want to send it instead of your base resume.
            </p>
          </div>
          <button
            class="inline-flex shrink-0 items-center justify-center rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-brand-800 shadow-sm transition-colors hover:bg-brand-100 disabled:opacity-60 sm:py-2"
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
