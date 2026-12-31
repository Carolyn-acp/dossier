<script setup lang="ts">
// Build a resume from scratch (or edit a saved one) and store it as a base resume.
// Routes: /resume/builder (new), /resume/builder?from=<id> (copy), /resume/builder/<id> (edit).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, RouterLink, useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import ResumeDownloadButtons from '@/components/ResumeDownloadButtons.vue'
import { loadStyle } from '@/lib/resumeStyle'
import { errorMessage } from '@/features/fixes/data'
import { resumeToText } from '@/features/fixes/tailor'
import type { ParsedResume } from '@/types/schemas'
import { normaliseSkill } from '../../../../supabase/functions/_shared/skills'
import { createResume, getResume, updateResume } from '../data'
import BulletListEditor from './BulletListEditor.vue'
import EntryCard from './EntryCard.vue'
import TagInput from './TagInput.vue'
import {
  blockingErrors,
  checklist,
  cleanDraft,
  draftFrom,
  emptyDraft,
  emptyEducation,
  emptyExperience,
  emptyLink,
  emptyProject,
  move,
  type Draft,
} from './draft'

const props = defineProps<{ id?: string }>()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const draft = ref<Draft>(emptyDraft())
const loading = ref(true)
const loadError = ref('')
const saving = ref(false)
const saveErrors = ref<string[]>([])
const savedMessage = ref('')
/** The stored row being edited, if any (null for a brand-new resume). */
const existing = ref<(ParsedResume & { updatedAt: string }) | null>(null)

// ---------- dirty tracking + local autosave ----------

const snapshot = ref('')
const fingerprint = () => JSON.stringify(cleanDraft(draft.value))
const dirty = computed(() => !loading.value && fingerprint() !== snapshot.value)

const storageKey = computed(() => `dossier:resume-builder:${props.id ?? 'new'}`)
interface LocalDraft {
  savedAt: string
  draft: Draft
}
const restorable = ref<LocalDraft | null>(null)

function readLocal(): LocalDraft | null {
  try {
    const raw = localStorage.getItem(storageKey.value)
    return raw ? (JSON.parse(raw) as LocalDraft) : null
  } catch {
    return null
  }
}
const clearLocal = () => localStorage.removeItem(storageKey.value)

let autosaveTimer: ReturnType<typeof setTimeout> | undefined
const lastAutosave = ref('')
watch(
  draft,
  () => {
    if (loading.value || restorable.value) return
    clearTimeout(autosaveTimer)
    autosaveTimer = setTimeout(() => {
      if (!dirty.value) return clearLocal()
      const entry: LocalDraft = { savedAt: new Date().toISOString(), draft: draft.value }
      localStorage.setItem(storageKey.value, JSON.stringify(entry))
      lastAutosave.value = entry.savedAt
    }, 800)
  },
  { deep: true },
)

function restoreLocal() {
  if (restorable.value) draft.value = draftFrom(restorable.value.draft)
  restorable.value = null
}
function discardLocal() {
  clearLocal()
  restorable.value = null
}

// ---------- loading ----------

async function load() {
  loading.value = true
  loadError.value = ''
  savedMessage.value = ''
  saveErrors.value = []
  existing.value = null
  try {
    if (props.id) {
      existing.value = await getResume(props.id)
      draft.value = draftFrom(existing.value)
    } else if (typeof route.query.from === 'string') {
      const source = await getResume(route.query.from)
      draft.value = draftFrom(source)
      draft.value.label = `${source.label} (copy)`
      draft.value.baseResumeId = null
    } else {
      draft.value = emptyDraft(auth.user?.email ?? '')
    }
  } catch (err) {
    loadError.value = `Could not load this resume: ${errorMessage(err)}`
    draft.value = emptyDraft(auth.user?.email ?? '')
  }
  snapshot.value = fingerprint()
  const local = readLocal()
  restorable.value =
    local && JSON.stringify(cleanDraft(draftFrom(local.draft))) !== snapshot.value ? local : null
  loading.value = false
}

/** Set right after creating a row, so moving to its edit URL doesn't reload it. */
let justCreated: ParsedResume | null = null

watch(
  () => [props.id, route.query.from],
  () => {
    if (justCreated && justCreated.id === props.id) {
      existing.value = { ...justCreated, updatedAt: new Date().toISOString() }
      justCreated = null
      return
    }
    load()
  },
  { immediate: true },
)

// ---------- saving ----------

const isTailored = computed(() => !!existing.value?.baseResumeId)

async function save(mode: 'update' | 'new-base') {
  saveErrors.value = blockingErrors(draft.value)
  savedMessage.value = ''
  if (saveErrors.value.length) return
  saving.value = true
  try {
    const clean = cleanDraft(draft.value)
    const content = {
      ...clean,
      rawText: resumeToText({ ...clean, id: '', userId: '', createdAt: '' }),
      baseResumeId: mode === 'new-base' ? null : clean.baseResumeId,
    }
    if (mode === 'update' && existing.value) {
      const saved = await updateResume(existing.value.id, content)
      existing.value = { ...saved, updatedAt: new Date().toISOString() }
      draft.value = draftFrom(saved)
      snapshot.value = fingerprint()
      clearLocal()
      savedMessage.value = `Saved changes to “${saved.label}”.`
    } else {
      const saved = await createResume(content)
      clearLocal()
      draft.value = draftFrom(saved)
      snapshot.value = fingerprint()
      // Further saves now update the new row.
      justCreated = saved
      await router.replace({ name: 'resume-builder-edit', params: { id: saved.id } })
      savedMessage.value = `Saved “${saved.label}” as a base resume. You can now use it on the Jobs page.`
    }
  } catch (err) {
    saveErrors.value = [`Could not save: ${errorMessage(err)}`]
  } finally {
    saving.value = false
  }
}

const primaryMode = computed<'update' | 'new-base'>(() => (existing.value ? 'update' : 'new-base'))

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    if (!saving.value && !loading.value) save(primaryMode.value)
  }
}
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault()
}
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
  clearTimeout(autosaveTimer)
  clearTimeout(previewTimer)
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
})
onBeforeRouteLeave(() => {
  if (!dirty.value || saving.value) return true
  return window.confirm(
    'You have unsaved changes. Leave anyway? (A draft stays in this browser, so you can restore it later.)',
  )
})

// ---------- preview ----------

const asResume = (): ParsedResume => ({
  ...cleanDraft(draft.value),
  id: existing.value?.id ?? 'draft',
  userId: '',
  createdAt: '',
})

const previewUrl = ref('')
const previewError = ref('')
const showPreview = ref(true)
let previewTimer: ReturnType<typeof setTimeout> | undefined
/** Bumped when the layout style is saved, so the preview re-renders with it. */
const styleVersion = ref(0)
watch(
  [draft, showPreview, styleVersion],
  () => {
    if (!showPreview.value || loading.value) return
    clearTimeout(previewTimer)
    previewTimer = setTimeout(async () => {
      try {
        const { resumeToPdf } = await import('@/lib/resumePdf')
        const bytes = await resumeToPdf(asResume(), loadStyle(asResume()))
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
        if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
        previewUrl.value = url
        previewError.value = ''
      } catch (err) {
        previewError.value = `Preview failed: ${errorMessage(err)}`
      }
    }, 700)
  },
  { deep: true, immediate: true },
)

// ---------- checklist + section nav ----------

const checks = computed(() => checklist(draft.value))
const score = computed(() =>
  Math.round((checks.value.filter((c) => c.done).length / checks.value.length) * 100),
)

const sections = [
  { id: 'contact', label: 'Contact' },
  { id: 'summary', label: 'Summary' },
  { id: 'education', label: 'Education' },
  { id: 'experience', label: 'Experience' },
  { id: 'projects', label: 'Projects' },
  { id: 'skills', label: 'Skills' },
  { id: 'certifications', label: 'Certifications' },
] as const

function jumpTo(id: string) {
  document.getElementById(`builder-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// ---------- entry helpers ----------

const hasContent = (entry: object) =>
  Object.values(entry).some((v) =>
    Array.isArray(v) ? v.some((x) => String(x).trim()) : String(v ?? '').trim(),
  )

function removeEntry<T extends object>(list: T[], i: number, what: string) {
  const entry = list[i]
  if (entry && hasContent(entry) && !window.confirm(`Remove this ${what}?`)) return
  list.splice(i, 1)
}

/** "Current" checkbox: no end date means ongoing; unticking opens the end-date field. */
function setCurrent(entry: { endDate?: string }, current: boolean) {
  if (current) delete entry.endDate
  else entry.endDate = ''
}

const SOFT_SUGGESTIONS = [
  'Teamwork',
  'Communication',
  'Problem solving',
  'Leadership',
  'Time management',
  'Adaptability',
  'Attention to detail',
  'Critical thinking',
]
/** Tech used in projects but not yet listed as a skill or tool. */
const techFromProjects = computed(() => {
  const listed = new Set([...draft.value.skills.technical, ...draft.value.skills.tools])
  return [...new Set(draft.value.projects.flatMap((p) => p.techStack))].filter(
    (s) => !listed.has(s),
  )
})

const LINK_TYPES = ['linkedin', 'github', 'portfolio', 'other'] as const
const LINK_PLACEHOLDER: Record<(typeof LINK_TYPES)[number], string> = {
  linkedin: 'https://linkedin.com/in/your-name',
  github: 'https://github.com/your-username',
  portfolio: 'https://your-site.com',
  other: 'https://…',
}

const summaryLength = computed(() => (draft.value.summary ?? '').trim().length)
const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="space-y-6">
    <div class="page-header">
      <div>
        <RouterLink to="/resume" class="link text-sm">← Resume</RouterLink>
        <h1 class="page-title mt-1">
          {{ existing ? 'Edit resume' : 'Build a resume' }}
        </h1>
        <p class="page-subtitle">
          Fill in each section. The preview shows exactly what “Download PDF” gives you; use
          “Customise layout” to change the template.
        </p>
      </div>
    </div>

    <p v-if="loading" class="text-sm text-fg-subtle">Loading…</p>

    <template v-else>
      <p v-if="loadError" class="alert-error">{{ loadError }}</p>

      <div v-if="restorable" class="alert-info flex flex-wrap items-center justify-between gap-3">
        <span>
          You have unsaved changes from {{ new Date(restorable.savedAt).toLocaleString() }} in this
          browser.
        </span>
        <span class="actions">
          <button class="btn-primary btn-sm" @click="restoreLocal">Restore them</button>
          <button class="btn-secondary btn-sm" @click="discardLocal">Discard</button>
        </span>
      </div>

      <!-- Save bar -->
      <section class="card z-10 space-y-3 sm:sticky sm:top-16">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div class="min-w-0 flex-1 sm:max-w-md">
            <label class="field-label" for="resume-label">Resume name</label>
            <input
              id="resume-label"
              v-model="draft.label"
              class="input"
              placeholder="e.g. Base resume – Data roles"
              maxlength="120"
            />
          </div>
          <div class="flex flex-col items-stretch gap-1 sm:items-end">
            <div class="actions">
              <button
                class="btn-primary"
                :disabled="saving || (!!existing && !dirty)"
                :title="`${primaryMode === 'update' ? 'Save changes' : 'Save'} (Ctrl/⌘ + S)`"
                @click="save(primaryMode)"
              >
                {{
                  saving
                    ? 'Saving…'
                    : primaryMode === 'update'
                      ? dirty
                        ? 'Save changes'
                        : 'Saved ✓'
                      : 'Save as base resume'
                }}
              </button>
              <button
                v-if="existing"
                class="btn-secondary"
                :disabled="saving"
                title="Keep the original and store this version as a separate base resume"
                @click="save('new-base')"
              >
                Save as new base resume
              </button>
              <ResumeDownloadButtons
                :resume="asResume()"
                :small="false"
                :can-save-for-resume="!!existing"
                @style-saved="styleVersion++"
              />
            </div>
            <p class="text-xs text-fg-subtle">
              <template v-if="dirty">
                Unsaved changes<template v-if="lastAutosave">
                  · draft kept in this browser at {{ formatTime(lastAutosave) }}</template
                >
              </template>
              <template v-else-if="existing">All changes saved</template>
            </p>
          </div>
        </div>
        <ul v-if="saveErrors.length" class="alert-error list-disc space-y-0.5 pl-8">
          <li v-for="e in saveErrors" :key="e">{{ e }}</li>
        </ul>
        <p v-if="savedMessage" class="alert-success">
          {{ savedMessage }}
          <RouterLink
            v-if="existing"
            :to="{ path: '/resume', query: { open: existing.id } }"
            class="link ml-1"
            >View it</RouterLink
          >
        </p>
      </section>

      <p v-if="isTailored" class="alert-warn">
        This is a tailored copy. “Save changes” keeps it linked to its original; “Save as new base
        resume” stores it as a standalone base resume instead.
      </p>

      <!-- Section nav -->
      <nav class="chip-scroll" aria-label="Resume sections">
        <button v-for="s in sections" :key="s.id" class="chip" @click="jumpTo(s.id)">
          {{ s.label }}
        </button>
      </nav>

      <div class="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <!-- Editor -->
        <div class="space-y-6 lg:col-span-3">
          <!-- Contact -->
          <section id="builder-contact" class="card scroll-mt-48 space-y-4">
            <h2 class="card-title">Contact</h2>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="sm:col-span-2">
                <label class="field-label" for="c-name">Full name *</label>
                <input id="c-name" v-model="draft.contact.name" class="input" autocomplete="name" />
              </div>
              <div>
                <label class="field-label" for="c-email">Email *</label>
                <input
                  id="c-email"
                  v-model="draft.contact.email"
                  type="email"
                  class="input"
                  autocomplete="email"
                />
              </div>
              <div>
                <label class="field-label" for="c-phone">Phone</label>
                <input
                  id="c-phone"
                  v-model="draft.contact.phone"
                  type="tel"
                  class="input"
                  autocomplete="tel"
                  placeholder="+65 8123 4567"
                />
              </div>
              <div class="sm:col-span-2">
                <label class="field-label" for="c-location">Location</label>
                <input
                  id="c-location"
                  v-model="draft.contact.location"
                  class="input"
                  placeholder="Singapore"
                />
              </div>
            </div>
            <div>
              <p class="field-label">Links</p>
              <div class="space-y-2">
                <div
                  v-for="(link, i) in draft.contact.links"
                  :key="i"
                  class="flex flex-col gap-2 sm:flex-row"
                >
                  <select
                    v-model="link.type"
                    class="input sm:w-36"
                    :aria-label="`Link ${i + 1} type`"
                  >
                    <option v-for="t in LINK_TYPES" :key="t" :value="t">
                      {{
                        t === 'linkedin'
                          ? 'LinkedIn'
                          : t === 'github'
                            ? 'GitHub'
                            : t[0]!.toUpperCase() + t.slice(1)
                      }}
                    </option>
                  </select>
                  <input
                    v-model="link.url"
                    type="url"
                    class="input flex-1"
                    :placeholder="LINK_PLACEHOLDER[link.type]"
                    :aria-label="`Link ${i + 1} address`"
                  />
                  <button class="btn-danger btn-sm" @click="draft.contact.links.splice(i, 1)">
                    Remove
                  </button>
                </div>
              </div>
              <button
                class="btn-ghost btn-sm mt-1 text-accent"
                @click="draft.contact.links.push(emptyLink())"
              >
                + Add link
              </button>
            </div>
          </section>

          <!-- Summary -->
          <section id="builder-summary" class="card scroll-mt-48 space-y-2">
            <h2 class="card-title">Summary</h2>
            <p class="text-sm text-fg-subtle">
              2–3 sentences: who you are, what you're good at, and the role you're after.
            </p>
            <textarea
              v-model="draft.summary"
              rows="4"
              class="input leading-relaxed"
              placeholder="Information Systems student at SMU with hands-on experience in data analysis and web development. Looking for a product or data analyst internship from May 2027."
            />
            <p
              class="text-right text-xs"
              :class="summaryLength > 600 ? 'text-amber-fg' : 'text-fg-subtle'"
            >
              {{ summaryLength }} / 600 characters
            </p>
          </section>

          <!-- Education -->
          <section id="builder-education" class="card scroll-mt-48 space-y-3">
            <h2 class="card-title">Education</h2>
            <EntryCard
              v-for="(e, i) in draft.education"
              :key="i"
              :title="e.school || 'New school'"
              :subtitle="e.degree"
              :index="i"
              :total="draft.education.length"
              @up="move(draft.education, i, -1)"
              @down="move(draft.education, i, 1)"
              @remove="removeEntry(draft.education, i, 'education entry')"
            >
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div class="sm:col-span-2">
                  <label class="field-label" :for="`ed-school-${i}`">School *</label>
                  <input
                    :id="`ed-school-${i}`"
                    v-model="e.school"
                    class="input"
                    placeholder="Singapore Management University"
                  />
                </div>
                <div class="sm:col-span-2">
                  <label class="field-label" :for="`ed-degree-${i}`">Qualification *</label>
                  <input
                    :id="`ed-degree-${i}`"
                    v-model="e.degree"
                    class="input"
                    placeholder="Bachelor of Science (Information Systems)"
                  />
                </div>
                <div>
                  <label class="field-label" :for="`ed-start-${i}`">Start</label>
                  <input :id="`ed-start-${i}`" v-model="e.startDate" type="month" class="input" />
                </div>
                <div>
                  <label class="field-label" :for="`ed-end-${i}`">End (or expected)</label>
                  <input
                    :id="`ed-end-${i}`"
                    v-model="e.endDate"
                    type="month"
                    class="input"
                    :disabled="e.endDate === undefined"
                  />
                  <label class="mt-1.5 flex items-center gap-2 text-sm text-fg-muted">
                    <input
                      type="checkbox"
                      :checked="e.endDate === undefined"
                      @change="setCurrent(e, ($event.target as HTMLInputElement).checked)"
                    />
                    Currently studying here
                  </label>
                </div>
                <div>
                  <label class="field-label" :for="`ed-gpa-${i}`">GPA / grades</label>
                  <input
                    :id="`ed-gpa-${i}`"
                    v-model="e.gpa"
                    class="input"
                    placeholder="3.7 / 4.0"
                  />
                </div>
              </div>
              <div>
                <p class="field-label">Highlights</p>
                <BulletListEditor
                  v-model="e.highlights"
                  placeholder="Dean's List 2025, relevant modules, CCAs, awards…"
                  add-label="Add highlight"
                />
              </div>
            </EntryCard>
            <button class="btn-secondary btn-sm" @click="draft.education.push(emptyEducation())">
              + Add education
            </button>
          </section>

          <!-- Experience -->
          <section id="builder-experience" class="card scroll-mt-48 space-y-3">
            <div>
              <h2 class="card-title">Experience</h2>
              <p class="mt-1 text-sm text-fg-subtle">
                Internships, part-time jobs, volunteering and leadership roles. Start each bullet
                with a verb and add a number where you can.
              </p>
            </div>
            <EntryCard
              v-for="(x, i) in draft.experience"
              :key="i"
              :title="x.title || 'New role'"
              :subtitle="x.company"
              :index="i"
              :total="draft.experience.length"
              @up="move(draft.experience, i, -1)"
              @down="move(draft.experience, i, 1)"
              @remove="removeEntry(draft.experience, i, 'role')"
            >
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label class="field-label" :for="`x-title-${i}`">Role *</label>
                  <input
                    :id="`x-title-${i}`"
                    v-model="x.title"
                    class="input"
                    placeholder="Data Analyst Intern"
                  />
                </div>
                <div>
                  <label class="field-label" :for="`x-company-${i}`">Organisation *</label>
                  <input
                    :id="`x-company-${i}`"
                    v-model="x.company"
                    class="input"
                    placeholder="M1 Limited"
                  />
                </div>
                <div class="sm:col-span-2">
                  <label class="field-label" :for="`x-loc-${i}`">Location</label>
                  <input
                    :id="`x-loc-${i}`"
                    v-model="x.location"
                    class="input"
                    placeholder="Singapore"
                  />
                </div>
                <div>
                  <label class="field-label" :for="`x-start-${i}`">Start</label>
                  <input :id="`x-start-${i}`" v-model="x.startDate" type="month" class="input" />
                </div>
                <div>
                  <label class="field-label" :for="`x-end-${i}`">End</label>
                  <input
                    :id="`x-end-${i}`"
                    v-model="x.endDate"
                    type="month"
                    class="input"
                    :disabled="x.endDate === undefined"
                  />
                  <label class="mt-1.5 flex items-center gap-2 text-sm text-fg-muted">
                    <input
                      type="checkbox"
                      :checked="x.endDate === undefined"
                      @change="setCurrent(x, ($event.target as HTMLInputElement).checked)"
                    />
                    I currently work here
                  </label>
                </div>
              </div>
              <div>
                <p class="field-label">What you did</p>
                <BulletListEditor
                  v-model="x.bullets"
                  placeholder="Built a dashboard that cut weekly reporting time by 30%"
                />
              </div>
            </EntryCard>
            <button class="btn-secondary btn-sm" @click="draft.experience.push(emptyExperience())">
              + Add role
            </button>
          </section>

          <!-- Projects -->
          <section id="builder-projects" class="card scroll-mt-48 space-y-3">
            <div>
              <h2 class="card-title">Projects</h2>
              <p class="mt-1 text-sm text-fg-subtle">
                School, hackathon or personal projects. Great when you have little work experience.
              </p>
            </div>
            <EntryCard
              v-for="(p, i) in draft.projects"
              :key="i"
              :title="p.name || 'New project'"
              :subtitle="p.techStack.join(', ')"
              :index="i"
              :total="draft.projects.length"
              @up="move(draft.projects, i, -1)"
              @down="move(draft.projects, i, 1)"
              @remove="removeEntry(draft.projects, i, 'project')"
            >
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label class="field-label" :for="`p-name-${i}`">Project name *</label>
                  <input
                    :id="`p-name-${i}`"
                    v-model="p.name"
                    class="input"
                    placeholder="Dossier – internship tracker"
                  />
                </div>
                <div>
                  <label class="field-label" :for="`p-url-${i}`">Link</label>
                  <input
                    :id="`p-url-${i}`"
                    v-model="p.url"
                    type="url"
                    class="input"
                    placeholder="https://github.com/…"
                  />
                </div>
                <div class="sm:col-span-2">
                  <label class="field-label" :for="`p-desc-${i}`">One-line description</label>
                  <input
                    :id="`p-desc-${i}`"
                    v-model="p.description"
                    class="input"
                    placeholder="Web app that matches students to internships"
                  />
                </div>
                <div class="sm:col-span-2">
                  <label class="field-label" :for="`p-tech-${i}`">Tech used</label>
                  <TagInput
                    :id="`p-tech-${i}`"
                    v-model="p.techStack"
                    :normalise="normaliseSkill"
                    placeholder="vue, supabase, python…"
                  />
                </div>
              </div>
              <div>
                <p class="field-label">What you did</p>
                <BulletListEditor
                  v-model="p.bullets"
                  placeholder="Designed the matching algorithm used by 200+ students"
                />
              </div>
            </EntryCard>
            <button class="btn-secondary btn-sm" @click="draft.projects.push(emptyProject())">
              + Add project
            </button>
          </section>

          <!-- Skills -->
          <section id="builder-skills" class="card scroll-mt-48 space-y-4">
            <div>
              <h2 class="card-title">Skills</h2>
              <p class="mt-1 text-sm text-fg-subtle">
                Job matching compares these with each posting, so list the exact names employers use
                (e.g. “sql”, “tableau”).
              </p>
            </div>
            <div>
              <label class="field-label" for="sk-tech">Technical skills</label>
              <TagInput
                id="sk-tech"
                v-model="draft.skills.technical"
                :normalise="normaliseSkill"
                :suggestions="techFromProjects"
                placeholder="python, sql, data analysis…"
              />
            </div>
            <div>
              <label class="field-label" for="sk-tools">Tools</label>
              <TagInput
                id="sk-tools"
                v-model="draft.skills.tools"
                :normalise="normaliseSkill"
                placeholder="git, excel, figma, tableau…"
              />
            </div>
            <div>
              <label class="field-label" for="sk-soft">Soft skills</label>
              <TagInput
                id="sk-soft"
                v-model="draft.skills.soft"
                :suggestions="SOFT_SUGGESTIONS"
                placeholder="Teamwork, communication…"
              />
            </div>
          </section>

          <!-- Certifications -->
          <section id="builder-certifications" class="card scroll-mt-48 space-y-3">
            <h2 class="card-title">Certifications</h2>
            <BulletListEditor
              v-model="draft.certifications"
              placeholder="Google Data Analytics Certificate (2025)"
              add-label="Add certification"
            />
          </section>
        </div>

        <!-- Sidebar: checklist + live preview -->
        <aside class="space-y-6 lg:col-span-2">
          <div
            class="space-y-6 lg:sticky lg:top-52 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto"
          >
            <section class="card space-y-3">
              <div class="flex items-center justify-between">
                <h2 class="card-title">Checklist</h2>
                <span class="text-sm font-medium text-accent">{{ score }}%</span>
              </div>
              <div class="h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div
                  class="h-full rounded-full bg-brand-500 transition-all"
                  :style="{ width: `${score}%` }"
                />
              </div>
              <ul class="space-y-1.5">
                <li v-for="c in checks" :key="c.id" class="flex gap-2 text-sm">
                  <span :class="c.done ? 'text-emerald-fg' : 'text-fg-faint'" aria-hidden="true">{{
                    c.done ? '✓' : '○'
                  }}</span>
                  <span>
                    <span :class="c.done ? 'text-fg-muted' : 'text-fg'">{{ c.label }}</span>
                    <span v-if="!c.done" class="block text-xs text-fg-subtle">{{ c.hint }}</span>
                  </span>
                </li>
              </ul>
            </section>

            <section class="card space-y-3">
              <div class="flex items-center justify-between">
                <h2 class="card-title">Preview</h2>
                <button class="btn-ghost btn-sm" @click="showPreview = !showPreview">
                  {{ showPreview ? 'Hide' : 'Show' }}
                </button>
              </div>
              <template v-if="showPreview">
                <p v-if="previewError" class="alert-error">{{ previewError }}</p>
                <iframe
                  v-if="previewUrl"
                  :src="`${previewUrl}#toolbar=0&navpanes=0&view=FitH`"
                  title="Resume PDF preview"
                  class="aspect-[1/1.414] w-full rounded-lg border border-line bg-white"
                />
                <p v-else class="text-sm text-fg-subtle">Rendering…</p>
              </template>
            </section>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>
