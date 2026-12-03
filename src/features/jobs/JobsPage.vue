<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { useApplicationsStore } from '@/features/applications/store'
import { jobFromRow, resumeFromRow } from '@/features/fixes/data'
import { useFixesStore } from '@/features/fixes/store'
import { searchJobs } from '@/lib/api'
import type { Job } from '@/types/schemas'

const keywords = ref('software intern')
const location = ref('Singapore')
const loading = ref(false)
const error = ref('')
const jobs = ref<Job[]>([])
const searched = ref(false)

const resumes = ref<{ id: string; label: string; base_resume_id: string | null }[]>([])
const resumeId = ref('')
/** The job whose "which resume?" picker is open. */
const picking = ref<string | null>(null)
const store = useApplicationsStore()
const saving = ref<string | null>(null)

async function loadContext() {
  const [r] = await Promise.all([
    supabase
      .from('resumes')
      .select('id,label,base_resume_id')
      .order('created_at', { ascending: false }),
    store.load(),
  ])
  resumes.value = r.data ?? []
}

const savedEntry = (jobId: string) => store.entries.find((e) => e.job.id === jobId)

/** A resume tailored for this company if there is one, else the newest original resume. */
function suggestedResume(job: Job): string {
  const company = job.company.toLowerCase()
  const tailored = company
    ? resumes.value.find((r) => r.base_resume_id && r.label.toLowerCase().includes(company))
    : undefined
  const original = resumes.value.find((r) => !r.base_resume_id && r.label !== 'Unparsed resume')
  return (tailored ?? original ?? resumes.value[0])?.id ?? ''
}

/** Only ask which resume when there is actually a choice. */
function startSave(job: Job) {
  error.value = ''
  resumeId.value = suggestedResume(job)
  if (resumes.value.length === 1) void save(job)
  else picking.value = job.id
}

/** Shows jobs already stored from earlier searches, so the page isn't empty while waiting. */
async function loadRecent() {
  const { data } = await supabase
    .from('jobs')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(20)
  // Don't overwrite live results if a search finished first.
  if (!searched.value && data) jobs.value = data.map(jobFromRow)
}

async function search() {
  const words = keywords.value.split(/[,\s]+/).filter(Boolean)
  if (!words.length) return
  loading.value = true
  error.value = ''
  try {
    jobs.value = await searchJobs({
      keywords: words,
      ...(location.value.trim() ? { location: location.value.trim() } : {}),
    })
    searched.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Search failed'
  } finally {
    loading.value = false
  }
}

/** Creates the application through the shared store so the Applications page stays in sync. */
async function save(job: Job) {
  if (!resumeId.value) return
  saving.value = job.id
  error.value = ''
  try {
    const { data, error: err } = await supabase
      .from('resumes')
      .select('*')
      .eq('id', resumeId.value)
      .single()
    if (err) throw err
    await store.create({ job, resume: resumeFromRow(data) })
    picking.value = null
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save'
  } finally {
    saving.value = null
  }
}

function salary(j: Job) {
  const s = j.salary
  if (!s || (!s.min && !s.max)) return ''
  const range = [s.min, s.max].filter(Boolean).join('–')
  return `${s.currency} ${range}${s.period !== 'unknown' ? `/${s.period}` : ''}`
}

/** Feature 3: open fix suggestions for this job (the store keeps it if it isn't in the DB). */
const router = useRouter()
const fixesStore = useFixesStore()
function openFixes(job: Job) {
  fixesStore.rememberJob(job)
  router.push(`/jobs/${encodeURIComponent(job.id)}/fixes`)
}

const SOURCE_NAMES: Record<string, string> = {
  mycareersfuture: 'MyCareersFuture',
  adzuna: 'Adzuna',
  manual: 'Manual',
}
const sourceName = (source: string) => SOURCE_NAMES[source] ?? source

onMounted(() => {
  void loadRecent()
  void loadContext()
})
</script>

<template>
  <div class="space-y-6">
    <div class="page-header">
      <div>
        <h1 class="page-title">Jobs</h1>
        <p class="page-subtitle">Search MyCareersFuture and Adzuna, then tailor and save.</p>
      </div>
    </div>

    <form
      class="card grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end"
      role="search"
      @submit.prevent="search"
    >
      <div class="min-w-48 flex-1">
        <label class="field-label" for="kw">Keywords</label>
        <input id="kw" v-model="keywords" class="input" placeholder="e.g. data analyst intern" />
      </div>
      <div class="min-w-40 flex-1">
        <label class="field-label" for="loc">Location</label>
        <input id="loc" v-model="location" class="input" placeholder="Singapore" />
      </div>
      <button class="btn-primary w-full sm:w-auto" :disabled="loading">
        {{ loading ? 'Searching…' : 'Search' }}
      </button>
    </form>

    <p v-if="error" class="alert-error">{{ error }}</p>
    <p v-if="searched && !jobs.length" class="card text-center text-sm text-fg-subtle">
      No jobs found. Try broader keywords.
    </p>

    <p v-if="jobs.length && !searched" class="text-sm text-fg-subtle">
      Recently found jobs. {{ loading ? 'Fetching new results…' : 'Search to get fresh results.' }}
    </p>

    <ul class="space-y-3">
      <li
        v-for="j in jobs"
        :key="j.id"
        class="card transition-shadow hover:border-brand-400/25 hover:bg-surface-2/50"
      >
        <h2 class="leading-snug font-semibold text-fg">{{ j.title }}</h2>
        <p class="mt-0.5 text-sm text-fg-subtle">{{ j.company || 'Unknown company' }}</p>
        <div class="mt-3 flex flex-wrap gap-1.5 text-xs">
          <span class="badge bg-surface-2 text-fg-subtle">{{ sourceName(j.source) }}</span>
          <span v-if="j.location" class="badge bg-brand-500/10 text-accent">{{ j.location }}</span>
          <span v-if="j.type !== 'unknown'" class="badge bg-brand-500/10 text-accent capitalize">{{
            j.type
          }}</span>
          <span v-if="salary(j)" class="badge bg-brand-500/10 text-accent">{{ salary(j) }}</span>
        </div>
        <p class="mt-3 line-clamp-3 text-sm text-fg-muted">{{ j.description }}</p>
        <RouterLink
          v-if="savedEntry(j.id)"
          :to="`/applications/${savedEntry(j.id)?.app.id}`"
          class="mt-3 flex items-center gap-1.5 text-xs text-emerald-fg hover:underline"
        >
          <span aria-hidden="true">✓</span>
          <span class="truncate"
            >Saved{{
              savedEntry(j.id)?.resume ? ` with ${savedEntry(j.id)?.resume?.label}` : ''
            }}</span
          >
        </RouterLink>
        <div class="actions mt-4">
          <button class="btn-primary btn-sm" @click="openFixes(j)">Suggest fixes</button>
          <button
            v-if="!savedEntry(j.id) && picking !== j.id"
            class="btn-secondary btn-sm"
            :disabled="saving === j.id"
            @click="startSave(j)"
          >
            {{ saving === j.id ? 'Saving…' : 'Save' }}
          </button>
          <a
            v-if="j.applyUrl"
            :href="j.applyUrl"
            target="_blank"
            rel="noopener"
            class="btn-ghost btn-sm text-accent sm:ml-auto"
            >View posting ↗</a
          >
        </div>

        <div v-if="picking === j.id && !savedEntry(j.id)" class="mt-3 border-t border-line pt-3">
          <p v-if="!resumes.length" class="alert-warn">
            You need a resume first.
            <RouterLink to="/resume" class="link">Add one on the Resume page</RouterLink>.
          </p>
          <div v-else>
            <label class="field-label" :for="`resume-${j.id}`">Which resume will you send?</label>
            <div class="actions">
              <select
                :id="`resume-${j.id}`"
                v-model="resumeId"
                class="input w-full max-w-full min-w-0 basis-full sm:w-auto sm:basis-auto sm:py-1.5"
              >
                <option v-for="r in resumes" :key="r.id" :value="r.id">{{ r.label }}</option>
              </select>
              <button class="btn-primary btn-sm" :disabled="saving === j.id" @click="save(j)">
                {{ saving === j.id ? 'Saving…' : 'Save' }}
              </button>
              <button class="btn-ghost btn-sm" @click="picking = null">Cancel</button>
            </div>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
