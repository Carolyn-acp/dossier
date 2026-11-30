<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { useApplicationsStore } from '@/features/applications/store'
import { resumeFromRow } from '@/features/fixes/data'
import { useFixesStore } from '@/features/fixes/store'
import { searchJobs } from '@/lib/api'
import type { Job } from '@/types/schemas'

const keywords = ref('software intern')
const location = ref('Singapore')
const loading = ref(false)
const error = ref('')
const jobs = ref<Job[]>([])
const searched = ref(false)

const resumes = ref<{ id: string; label: string }[]>([])
const resumeId = ref('')
const store = useApplicationsStore()
const saving = ref<string | null>(null)

async function loadContext() {
  const [r] = await Promise.all([
    supabase.from('resumes').select('id,label').order('created_at', { ascending: false }),
    store.load(),
  ])
  resumes.value = r.data ?? []
  resumeId.value = resumes.value[0]?.id ?? ''
}

const isSaved = (jobId: string) => store.entries.some((e) => e.job.id === jobId)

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

onMounted(loadContext)
</script>

<template>
  <div class="space-y-6">
    <div class="page-header">
      <div>
        <h1 class="page-title">Jobs</h1>
        <p class="page-subtitle">Search MyCareersFuture and Adzuna, then tailor and save.</p>
      </div>
    </div>

    <form class="card flex flex-wrap items-end gap-3" @submit.prevent="search">
      <div class="min-w-48 flex-1">
        <label class="field-label" for="kw">Keywords</label>
        <input id="kw" v-model="keywords" class="input" placeholder="e.g. data analyst intern" />
      </div>
      <div class="min-w-40 flex-1">
        <label class="field-label" for="loc">Location</label>
        <input id="loc" v-model="location" class="input" placeholder="Singapore" />
      </div>
      <button class="btn-primary" :disabled="loading">
        {{ loading ? 'Searching…' : 'Search' }}
      </button>
    </form>

    <p v-if="!resumes.length" class="alert-warn">
      You need a resume before you can save jobs.
      <RouterLink to="/resume" class="link">Add one on the Resume page</RouterLink>.
    </p>
    <div v-else class="flex flex-wrap items-center gap-2 text-sm">
      <label for="resume-pick" class="text-fg-muted">Save applications with</label>
      <select id="resume-pick" v-model="resumeId" class="input w-auto py-1.5">
        <option v-for="r in resumes" :key="r.id" :value="r.id">{{ r.label }}</option>
      </select>
    </div>

    <p v-if="error" class="alert-error">{{ error }}</p>
    <p v-if="searched && !jobs.length" class="card text-center text-sm text-fg-subtle">
      No jobs found. Try broader keywords.
    </p>

    <ul class="space-y-3">
      <li
        v-for="j in jobs"
        :key="j.id"
        class="card transition-shadow hover:border-brand-400/25 hover:bg-surface-2/50"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 class="font-semibold text-fg">{{ j.title }}</h2>
            <p class="text-sm text-fg-subtle">{{ j.company || 'Unknown company' }}</p>
          </div>
          <span class="badge bg-surface-2 text-fg-muted">{{ sourceName(j.source) }}</span>
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5 text-xs">
          <span v-if="j.location" class="badge bg-brand-500/10 text-accent">{{ j.location }}</span>
          <span v-if="j.type !== 'unknown'" class="badge bg-brand-500/10 text-accent capitalize">{{
            j.type
          }}</span>
          <span v-if="salary(j)" class="badge bg-brand-500/10 text-accent">{{ salary(j) }}</span>
        </div>
        <p class="mt-3 line-clamp-3 text-sm text-fg-muted">{{ j.description }}</p>
        <div class="mt-4 flex flex-wrap items-center gap-2">
          <button class="btn-primary btn-sm" @click="openFixes(j)">Suggest fixes</button>
          <span v-if="isSaved(j.id)" class="badge bg-emerald-500/10 text-emerald-fg">Saved ✓</span>
          <button
            v-else
            class="btn-secondary btn-sm"
            :disabled="!resumeId || saving === j.id"
            @click="save(j)"
          >
            {{ saving === j.id ? 'Saving…' : 'Save to applications' }}
          </button>
          <a :href="j.applyUrl" target="_blank" rel="noopener" class="link ml-auto text-sm"
            >View posting ↗</a
          >
        </div>
      </li>
    </ul>
  </div>
</template>
