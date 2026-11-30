<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { supabase } from '@/lib/supabase'
import { parseResume } from '@/lib/api'
import { extractPdfText } from '@/lib/pdf'
import type { ParsedResume } from '@/types/schemas'

const rawText = ref('')
const loading = ref(false)
const error = ref('')
const resume = ref<ParsedResume | null>(null)
const saved = ref<{ id: string; label: string; created_at: string }[]>([])

async function loadSaved() {
  const { data } = await supabase
    .from('resumes')
    .select('id,label,created_at')
    .order('created_at', { ascending: false })
  saved.value = data ?? []
}

async function openSaved(id: string) {
  error.value = ''
  const { data, error: err } = await supabase.from('resumes').select('*').eq('id', id).single()
  if (err || !data) {
    error.value = err?.message ?? 'Resume not found'
    return
  }
  resume.value = {
    id: data.id,
    userId: data.user_id,
    label: data.label,
    baseResumeId: data.base_resume_id,
    createdAt: data.created_at,
    rawText: data.raw_text,
    contact: data.contact,
    summary: data.summary ?? undefined,
    education: data.education,
    skills: data.skills,
    experience: data.experience,
    projects: data.projects,
    certifications: data.certifications,
  }
}

async function onFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  error.value = ''
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  const isText = file.type.startsWith('text/') || /\.(txt|md)$/i.test(file.name)
  if (!isPdf && !isText) {
    error.value = 'Upload a PDF, .txt or .md file, or paste the text below.'
    return
  }
  try {
    if (isPdf) {
      const text = await extractPdfText(file)
      if (!text) {
        error.value = 'No text found in this PDF (it may be a scan). Paste the text below instead.'
        return
      }
      rawText.value = text
    } else {
      rawText.value = await file.text()
    }
  } catch {
    error.value = 'Could not read that file. Paste the text below instead.'
  }
}

/** Stores the raw text only (no LLM). Handy before the LLM key is set up. */
async function saveWithoutParsing() {
  if (!rawText.value.trim()) return
  loading.value = true
  error.value = ''
  const { data: userData } = await supabase.auth.getUser()
  const { error: err } = await supabase.from('resumes').insert({
    user_id: userData.user?.id,
    label: 'Unparsed resume',
    raw_text: rawText.value.trim(),
  })
  if (err) error.value = err.message
  else await loadSaved()
  loading.value = false
}

async function submit() {
  if (!rawText.value.trim()) return
  loading.value = true
  error.value = ''
  try {
    resume.value = await parseResume(rawText.value)
    await loadSaved()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Something went wrong'
  } finally {
    loading.value = false
  }
}

onMounted(loadSaved)
</script>

<template>
  <h1 class="mb-4 text-2xl font-semibold">Resume</h1>

  <section class="mb-6 rounded bg-white p-4">
    <label class="mb-2 block text-sm font-medium"
      >Upload a PDF, .txt or .md file, or paste your resume text</label
    >
    <input
      type="file"
      accept=".pdf,.txt,.md,application/pdf,text/plain"
      class="mb-3 block text-sm"
      @change="onFile"
    />
    <textarea
      v-model="rawText"
      rows="10"
      class="w-full rounded border p-2 text-sm"
      placeholder="Paste resume text here…"
    />
    <div class="mt-3 flex items-center gap-3">
      <button
        class="rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
        :disabled="loading || !rawText.trim()"
        @click="submit"
      >
        {{ loading ? 'Working…' : 'Parse resume' }}
      </button>
      <button
        class="rounded border px-4 py-2 text-sm disabled:opacity-50"
        :disabled="loading || !rawText.trim()"
        @click="saveWithoutParsing"
      >
        Save without parsing
      </button>
      <p v-if="error" class="text-sm text-red-600">{{ error }}</p>
    </div>
  </section>

  <section v-if="saved.length" class="mb-6">
    <h2 class="mb-2 text-sm font-medium text-gray-500">Saved resumes</h2>
    <ul class="space-y-1 text-sm">
      <li v-for="r in saved" :key="r.id">
        <button class="underline" @click="openSaved(r.id)">
          {{ r.label }} · {{ new Date(r.created_at).toLocaleString() }}
        </button>
      </li>
    </ul>
  </section>

  <section v-if="resume" class="space-y-4 rounded bg-white p-4 text-sm">
    <div>
      <p class="text-lg font-semibold">{{ resume.contact.name || '(no name found)' }}</p>
      <p class="text-gray-500">
        {{
          [resume.contact.email, resume.contact.phone, resume.contact.location]
            .filter(Boolean)
            .join(' · ')
        }}
      </p>
    </div>
    <p v-if="resume.summary">{{ resume.summary }}</p>

    <div>
      <h3 class="font-medium">Skills</h3>
      <p>Technical: {{ resume.skills.technical.join(', ') || '—' }}</p>
      <p>Tools: {{ resume.skills.tools.join(', ') || '—' }}</p>
      <p>Soft: {{ resume.skills.soft.join(', ') || '—' }}</p>
    </div>

    <div v-if="resume.education.length">
      <h3 class="font-medium">Education</h3>
      <p v-for="(e, i) in resume.education" :key="i">{{ e.degree }}, {{ e.school }}</p>
    </div>

    <div v-if="resume.experience.length">
      <h3 class="font-medium">Experience</h3>
      <div v-for="(x, i) in resume.experience" :key="i" class="mb-2">
        <p>{{ x.title }} @ {{ x.company }}</p>
        <ul class="list-disc pl-5">
          <li v-for="(b, j) in x.bullets" :key="j">{{ b }}</li>
        </ul>
      </div>
    </div>

    <div v-if="resume.projects.length">
      <h3 class="font-medium">Projects</h3>
      <div v-for="(p, i) in resume.projects" :key="i" class="mb-2">
        <p>
          {{ p.name }} <span class="text-gray-500">({{ p.techStack.join(', ') }})</span>
        </p>
        <ul class="list-disc pl-5">
          <li v-for="(b, j) in p.bullets" :key="j">{{ b }}</li>
        </ul>
      </div>
    </div>
  </section>
</template>
