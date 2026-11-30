<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { useApplicationsStore } from '@/features/applications/store'
import { resumeFromRow } from '@/features/fixes/data'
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

onMounted(loadContext)
</script>

<template>
  <h1 class="mb-4 text-2xl font-semibold">Jobs</h1>

  <form class="mb-4 flex flex-wrap items-end gap-3 rounded bg-white p-4" @submit.prevent="search">
    <label class="text-sm">
      Keywords
      <input v-model="keywords" class="mt-1 block rounded border px-2 py-1" />
    </label>
    <label class="text-sm">
      Location
      <input v-model="location" class="mt-1 block rounded border px-2 py-1" />
    </label>
    <button
      class="rounded bg-black px-4 py-1.5 text-sm text-white disabled:opacity-50"
      :disabled="loading"
    >
      {{ loading ? 'Searching…' : 'Search' }}
    </button>
  </form>

  <p v-if="!resumes.length" class="mb-4 rounded bg-yellow-50 p-3 text-sm">
    You need a resume before you can save jobs.
    <RouterLink to="/resume" class="underline">Add one on the Resume page</RouterLink>.
  </p>
  <label v-else class="mb-4 block text-sm">
    Save applications with resume:
    <select v-model="resumeId" class="ml-2 rounded border px-2 py-1">
      <option v-for="r in resumes" :key="r.id" :value="r.id">{{ r.label }}</option>
    </select>
  </label>

  <p v-if="error" class="mb-4 text-sm text-red-600">{{ error }}</p>
  <p v-if="searched && !jobs.length" class="text-sm text-gray-500">No jobs found.</p>

  <ul class="space-y-3">
    <li v-for="j in jobs" :key="j.id" class="rounded border bg-white p-4">
      <div class="font-medium">{{ j.title }} — {{ j.company || 'Unknown company' }}</div>
      <div class="text-sm text-gray-500">
        {{ [j.location, j.type, salary(j), j.source].filter(Boolean).join(' · ') }}
      </div>
      <p class="mt-2 line-clamp-3 text-sm">{{ j.description }}</p>
      <div class="mt-3 flex items-center gap-4 text-sm">
        <a :href="j.applyUrl" target="_blank" rel="noopener" class="underline">View posting ↗</a>
        <span v-if="isSaved(j.id)" class="text-green-700">Saved ✓</span>
        <button
          v-else
          class="rounded border px-3 py-1 disabled:opacity-50"
          :disabled="!resumeId || saving === j.id"
          @click="save(j)"
        >
          {{ saving === j.id ? 'Saving…' : 'Save to applications' }}
        </button>
      </div>
    </li>
  </ul>
</template>
