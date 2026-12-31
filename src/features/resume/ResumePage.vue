<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { parseResume } from '@/lib/api'
import { extractPdfText } from '@/lib/pdf'
import ResumeDownloadButtons from '@/components/ResumeDownloadButtons.vue'
import DeleteResumeDialog from './DeleteResumeDialog.vue'
import type { ParsedResume } from '@/types/schemas'

const rawText = ref('')
const loading = ref(false)
const error = ref('')
const resume = ref<ParsedResume | null>(null)
const saved = ref<
  { id: string; label: string; created_at: string; base_resume_id: string | null }[]
>([])
const detail = ref<HTMLElement | null>(null)
const route = useRoute()
const confirmingDelete = ref(false)
const notice = ref('')

async function onDeleted(id: string) {
  const label = saved.value.find((r) => r.id === id)?.label ?? resume.value?.label ?? 'Resume'
  if (resume.value?.id === id) resume.value = null
  notice.value = `Deleted “${label}”.`
  await loadSaved()
}

async function loadSaved() {
  const { data } = await supabase
    .from('resumes')
    .select('id,label,created_at,base_resume_id')
    .order('created_at', { ascending: false })
  saved.value = data ?? []
}

async function openSaved(id: string) {
  error.value = ''
  notice.value = ''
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
  // The details sit below the form, so bring them into view.
  await nextTick()
  detail.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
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

onMounted(async () => {
  await loadSaved()
  // The builder links back here with ?open=<id> after saving.
  if (typeof route.query.open === 'string') await openSaved(route.query.open)
})
</script>

<template>
  <div class="space-y-6">
    <div class="page-header">
      <div>
        <h1 class="page-title">Resume</h1>
        <p class="page-subtitle">
          Upload your resume, or build one here. Dossier turns it into structured data for matching
          and fixes.
        </p>
      </div>
      <RouterLink to="/resume/builder" class="btn-primary">+ Build a resume</RouterLink>
    </div>

    <div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <!-- Add a resume -->
      <section class="card space-y-4 lg:col-span-2">
        <h2 class="card-title">Add a resume</h2>

        <label
          class="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-brand-400/25 bg-brand-500/10 px-4 py-6 text-center transition-colors hover:border-brand-400/60 hover:bg-brand-500/10"
        >
          <svg
            class="size-6 text-accent"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"
            />
          </svg>
          <span class="text-sm font-medium text-accent">Choose a file</span>
          <span class="text-xs text-fg-subtle">PDF, .txt or .md</span>
          <input
            type="file"
            accept=".pdf,.txt,.md,application/pdf,text/plain"
            class="sr-only"
            @change="onFile"
          />
        </label>

        <div>
          <label class="field-label" for="resume-text">Or paste the text</label>
          <textarea
            id="resume-text"
            v-model="rawText"
            rows="8"
            class="input font-mono leading-relaxed sm:text-xs"
            placeholder="Paste resume text here…"
          />
        </div>

        <p v-if="error" class="alert-error">{{ error }}</p>

        <div class="actions sm:gap-3">
          <button class="btn-primary" :disabled="loading || !rawText.trim()" @click="submit">
            {{ loading ? 'Working…' : 'Parse resume' }}
          </button>
          <button
            class="btn-secondary"
            :disabled="loading || !rawText.trim()"
            @click="saveWithoutParsing"
          >
            Save without parsing
          </button>
        </div>
      </section>

      <!-- Saved resumes -->
      <section class="card h-fit">
        <h2 class="card-title mb-3">Saved resumes</h2>
        <p v-if="notice" class="alert-success mb-3" role="status">{{ notice }}</p>
        <p v-if="!saved.length" class="text-sm text-fg-subtle">
          None yet. Upload one, or
          <RouterLink to="/resume/builder" class="link">build one from scratch</RouterLink>.
        </p>
        <ul class="-mx-2 space-y-1">
          <li v-for="r in saved" :key="r.id">
            <button
              class="w-full rounded-lg px-2 py-2 text-left transition-colors hover:bg-brand-500/10"
              :class="resume?.id === r.id ? 'bg-brand-500/10' : ''"
              @click="openSaved(r.id)"
            >
              <span class="flex items-center gap-2">
                <span
                  class="min-w-0 truncate text-sm font-medium"
                  :class="resume?.id === r.id ? 'text-accent' : 'text-fg'"
                  >{{ r.label }}</span
                >
                <span
                  class="badge shrink-0 px-1.5! py-0! text-[10px]"
                  :class="
                    r.base_resume_id ? 'bg-surface-2 text-fg-subtle' : 'bg-brand-500/10 text-accent'
                  "
                  >{{ r.base_resume_id ? 'Tailored' : 'Base' }}</span
                >
              </span>
              <span class="flex items-center justify-between gap-2 text-xs">
                <span class="text-fg-subtle">{{ new Date(r.created_at).toLocaleString() }}</span>
                <span class="font-medium text-accent">View →</span>
              </span>
            </button>
          </li>
        </ul>
      </section>
    </div>

    <!-- Parsed resume -->
    <section v-if="resume" ref="detail" class="card scroll-mt-20 space-y-6">
      <DeleteResumeDialog v-model:open="confirmingDelete" :resume="resume" @deleted="onDeleted" />
      <div class="border-b border-line pb-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <p class="text-xl font-semibold text-fg">
            {{ resume.contact.name || '(no name found)' }}
          </p>
          <div class="actions">
            <RouterLink :to="`/resume/builder/${resume.id}`" class="btn-secondary btn-sm">
              {{
                resume.experience.length || resume.education.length
                  ? 'Edit'
                  : 'Fill in with the builder'
              }}
            </RouterLink>
            <RouterLink
              :to="{ path: '/resume/builder', query: { from: resume.id } }"
              class="btn-secondary btn-sm"
              title="Copy this resume into the builder and save it as a new base resume"
            >
              Duplicate as new base
            </RouterLink>
            <ResumeDownloadButtons
              v-if="resume.experience.length || resume.education.length"
              :resume="resume"
            />
            <button class="btn-danger btn-sm" @click="confirmingDelete = true">Delete</button>
          </div>
        </div>
        <p class="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-fg-subtle">
          <span
            v-for="c in [
              resume.contact.email,
              resume.contact.phone,
              resume.contact.location,
            ].filter(Boolean)"
            :key="c"
            class="min-w-0 break-all"
            >{{ c }}</span
          >
        </p>
        <p v-if="resume.summary" class="mt-3 text-sm">{{ resume.summary }}</p>
      </div>

      <!-- Unparsed resumes only have their text, so show that -->
      <div v-if="!resume.experience.length && !resume.education.length && resume.rawText">
        <h3 class="section-label mb-2">Resume text (not parsed)</h3>
        <pre class="max-h-96 overflow-auto text-xs whitespace-pre-wrap">{{ resume.rawText }}</pre>
      </div>

      <div>
        <h3 class="section-label mb-2">Skills</h3>
        <div class="flex flex-wrap gap-1.5">
          <span
            v-for="s in [...resume.skills.technical, ...resume.skills.tools]"
            :key="s"
            class="badge bg-brand-500/10 text-accent"
            >{{ s }}</span
          >
          <span v-for="s in resume.skills.soft" :key="s" class="badge bg-surface-2 text-fg-muted">{{
            s
          }}</span>
          <span
            v-if="
              !resume.skills.technical.length &&
              !resume.skills.tools.length &&
              !resume.skills.soft.length
            "
            class="text-sm text-fg-subtle"
            >None found</span
          >
        </div>
      </div>

      <div v-if="resume.education.length">
        <h3 class="section-label mb-2">Education</h3>
        <p v-for="(e, i) in resume.education" :key="i" class="text-sm">
          <span class="font-medium text-fg">{{ e.degree }}</span
          >, {{ e.school }}
        </p>
      </div>

      <div v-if="resume.experience.length">
        <h3 class="section-label mb-2">Experience</h3>
        <div v-for="(x, i) in resume.experience" :key="i" class="mb-4 last:mb-0">
          <p class="text-sm font-medium text-fg">
            {{ x.title }} <span class="font-normal text-fg-subtle">· {{ x.company }}</span>
          </p>
          <ul class="mt-1 list-disc space-y-0.5 pl-5 text-sm marker:text-accent">
            <li v-for="(b, j) in x.bullets" :key="j">{{ b }}</li>
          </ul>
        </div>
      </div>

      <div v-if="resume.projects.length">
        <h3 class="section-label mb-2">Projects</h3>
        <div v-for="(p, i) in resume.projects" :key="i" class="mb-4 last:mb-0">
          <p class="text-sm font-medium text-fg">
            {{ p.name }}
            <span v-if="p.techStack.length" class="font-normal text-fg-subtle"
              >· {{ p.techStack.join(', ') }}</span
            >
          </p>
          <ul class="mt-1 list-disc space-y-0.5 pl-5 text-sm marker:text-accent">
            <li v-for="(b, j) in p.bullets" :key="j">{{ b }}</li>
          </ul>
        </div>
      </div>
    </section>
  </div>
</template>
