<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { generateFixes } from '@/lib/api'
import type { FixSuggestion } from '@/types/schemas'

const props = defineProps<{ jobId: string }>()

const job = ref<{ title: string; company: string } | null>(null)
const resumes = ref<{ id: string; label: string }[]>([])
const resumeId = ref('')
const fixes = ref<FixSuggestion | null>(null)
const loading = ref(false)
const error = ref('')
const copied = ref<number | null>(null)

const badge = {
  high: 'bg-red-100 text-red-700',
  medium: 'bg-yellow-100 text-yellow-800',
  low: 'bg-gray-100 text-gray-700',
}

async function loadContext() {
  const [j, r] = await Promise.all([
    supabase.from('jobs').select('title,company').eq('id', props.jobId).maybeSingle(),
    supabase.from('resumes').select('id,label').order('created_at', { ascending: false }),
  ])
  job.value = j.data
  resumes.value = r.data ?? []
  resumeId.value = resumes.value[0]?.id ?? ''
}

/** Show the most recent saved suggestion for this job + resume, if any. */
async function loadExisting() {
  fixes.value = null
  if (!resumeId.value) return
  const { data } = await supabase
    .from('fix_suggestions')
    .select('*')
    .eq('job_id', props.jobId)
    .eq('resume_id', resumeId.value)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (data) {
    fixes.value = {
      jobId: data.job_id,
      resumeId: data.resume_id,
      createdAt: data.created_at,
      missingKeywords: data.missing_keywords,
      bulletRewrites: data.bullet_rewrites,
      overallNote: data.overall_note,
    }
  }
}

async function generate() {
  if (!resumeId.value) return
  loading.value = true
  error.value = ''
  try {
    fixes.value = await generateFixes(resumeId.value, props.jobId)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Something went wrong'
  } finally {
    loading.value = false
  }
}

async function copy(text: string, i: number) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = i
    setTimeout(() => (copied.value = null), 1500)
  } catch {
    error.value = 'Could not copy. Select the text and copy it manually.'
  }
}

watch(resumeId, loadExisting)
onMounted(async () => {
  await loadContext()
  await loadExisting()
})
</script>

<template>
  <RouterLink to="/applications" class="text-sm underline">← Applications</RouterLink>
  <h1 class="mt-2 mb-1 text-2xl font-semibold">Suggested fixes</h1>
  <p v-if="job" class="mb-4 text-sm text-gray-500">{{ job.title }} — {{ job.company }}</p>

  <p v-if="!resumes.length" class="rounded bg-yellow-50 p-3 text-sm">
    You need a resume first. <RouterLink to="/resume" class="underline">Add one</RouterLink>.
  </p>

  <div v-else class="mb-4 flex flex-wrap items-center gap-3 rounded bg-white p-4 text-sm">
    <label>
      Resume:
      <select v-model="resumeId" class="ml-1 rounded border px-2 py-1">
        <option v-for="r in resumes" :key="r.id" :value="r.id">{{ r.label }}</option>
      </select>
    </label>
    <button
      class="rounded bg-black px-4 py-1.5 text-white disabled:opacity-50"
      :disabled="loading"
      @click="generate"
    >
      {{ loading ? 'Analysing…' : fixes ? 'Regenerate' : 'Suggest fixes' }}
    </button>
    <span class="text-gray-500">Suggestions only. Nothing is changed or sent.</span>
  </div>

  <p v-if="error" class="mb-4 text-sm text-red-600">{{ error }}</p>

  <template v-if="fixes">
    <p v-if="fixes.overallNote" class="mb-4 rounded bg-white p-4 text-sm">
      {{ fixes.overallNote }}
    </p>

    <section class="mb-6">
      <h2 class="mb-2 font-medium">Missing keywords</h2>
      <p v-if="!fixes.missingKeywords.length" class="text-sm text-gray-500">
        None found. Your resume covers what the job asks for.
      </p>
      <ul class="space-y-2">
        <li v-for="(k, i) in fixes.missingKeywords" :key="i" class="rounded bg-white p-3 text-sm">
          <span class="font-medium">{{ k.keyword }}</span>
          <span class="ml-2 rounded px-2 py-0.5 text-xs" :class="badge[k.importance]">
            {{ k.importance }}
          </span>
          <p class="mt-1 text-gray-600">{{ k.tip }}</p>
        </li>
      </ul>
    </section>

    <section>
      <h2 class="mb-2 font-medium">Bullet rewrites</h2>
      <p v-if="!fixes.bulletRewrites.length" class="text-sm text-gray-500">
        No rewrites suggested. If your resume was saved without parsing, parse it first to get
        bullet-level suggestions.
      </p>
      <ul class="space-y-3">
        <li v-for="(r, i) in fixes.bulletRewrites" :key="i" class="rounded bg-white p-4 text-sm">
          <p class="text-xs text-gray-500 uppercase">
            {{ r.section }} #{{ r.itemIndex + 1 }} · bullet {{ r.bulletIndex + 1 }}
          </p>
          <p class="mt-1 text-gray-500 line-through">{{ r.original }}</p>
          <p class="mt-1">{{ r.suggested }}</p>
          <p class="mt-1 text-gray-600">Why: {{ r.reason }}</p>
          <button class="mt-2 text-xs underline" @click="copy(r.suggested, i)">
            {{ copied === i ? 'Copied ✓' : 'Copy suggestion' }}
          </button>
        </li>
      </ul>
    </section>
  </template>
</template>
