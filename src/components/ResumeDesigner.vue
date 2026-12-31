<script setup lang="ts">
// Full-screen dialog to pick a template and customise the PDF layout, with a live preview.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { ParsedResume } from '@/types/schemas'
import {
  ACCENT_SWATCHES,
  applyTemplate,
  hasOwnStyle,
  isPristineTemplate,
  LIMITS,
  loadStyle,
  normaliseStyle,
  saveDefaultStyle,
  saveStyle,
  clearStyle,
  SECTION_LABELS,
  TEMPLATES,
  templateById,
  type ResumeStyle,
} from '@/lib/resumeStyle'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  resume: ParsedResume
  /** False for a draft that isn't stored yet: changes then go to the default style only. */
  canSaveForResume?: boolean
}>()
const emit = defineEmits<{ saved: [style: ResumeStyle] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const style = ref<ResumeStyle>(loadStyle(props.resume))
const alsoDefault = ref(false)
const tab = ref<'template' | 'text' | 'layout' | 'sections' | 'preview'>('template')
const status = ref('')
const busy = ref(false)

const forResume = computed(() => props.canSaveForResume !== false && !!props.resume.id)

watch(
  open,
  (isOpen) => {
    if (isOpen) {
      style.value = loadStyle(props.resume)
      alsoDefault.value = !forResume.value
      status.value = ''
      if (!dialog.value?.open) dialog.value?.showModal()
    } else if (dialog.value?.open) dialog.value.close()
  },
  { flush: 'post' },
)

// ---------- live preview ----------

const previewUrl = ref('')
const pages = ref(1)
const fits = ref(true)
const scale = ref(1)
const previewError = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  [style, open],
  () => {
    if (!open.value) return
    clearTimeout(timer)
    timer = setTimeout(async () => {
      try {
        const { renderResumePdf } = await import('@/lib/resumePdf')
        const res = await renderResumePdf(props.resume, style.value)
        const url = URL.createObjectURL(
          new Blob([res.bytes as BlobPart], { type: 'application/pdf' }),
        )
        if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
        previewUrl.value = url
        pages.value = res.pages
        fits.value = res.fits
        scale.value = res.scale
        previewError.value = ''
      } catch (err) {
        previewError.value = `Preview failed: ${err instanceof Error ? err.message : String(err)}`
      }
    }, 350)
  },
  { deep: true },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
})

// ---------- actions ----------

function pickTemplate(id: ResumeStyle['template']) {
  style.value = applyTemplate(style.value, id)
}
function resetLook() {
  style.value = applyTemplate(style.value, style.value.template)
}
function resetSections() {
  style.value = { ...style.value, sections: normaliseStyle({}).sections }
}
function moveSection(i: number, delta: -1 | 1) {
  const list = style.value.sections
  const j = i + delta
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j]!, list[i]!]
}

function persist() {
  const s = normaliseStyle(style.value)
  if (forResume.value) saveStyle(props.resume.id, s)
  if (alsoDefault.value || !forResume.value) saveDefaultStyle(s)
  emit('saved', s)
  return s
}

function save() {
  persist()
  status.value = forResume.value
    ? alsoDefault.value
      ? 'Saved for this resume and as your default.'
      : 'Saved for this resume.'
    : 'Saved as your default style.'
  open.value = false
}

async function saveAndDownload() {
  busy.value = true
  try {
    const s = persist()
    const { downloadResumePdf } = await import('@/lib/resumePdf')
    await downloadResumePdf(props.resume, s)
    open.value = false
  } catch (err) {
    previewError.value = `Could not create the PDF: ${err instanceof Error ? err.message : String(err)}`
  } finally {
    busy.value = false
  }
}

function useDefault() {
  if (props.resume.id) clearStyle(props.resume.id)
  style.value = loadStyle(props.resume)
}

const customised = computed(() => !isPristineTemplate(style.value))
const ownStyle = computed(() => hasOwnStyle(props.resume.id))

const TABS = [
  { id: 'template', label: 'Template' },
  { id: 'text', label: 'Text & colour' },
  { id: 'layout', label: 'Layout' },
  { id: 'sections', label: 'Sections' },
  { id: 'preview', label: 'Preview' },
] as const

const fmt = (n: number, digits = 1) => n.toFixed(digits).replace(/\.0+$/, '')
</script>

<template>
  <dialog
    ref="dialog"
    class="m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 backdrop:bg-black/60 sm:m-auto sm:h-[min(92dvh,900px)] sm:w-[min(96vw,1200px)] sm:rounded-xl"
    aria-labelledby="designer-title"
    @close="open = false"
    @cancel.prevent="open = false"
  >
    <div
      v-if="open"
      class="flex h-full flex-col overflow-hidden border border-line bg-surface text-fg sm:rounded-xl"
    >
      <!-- Header -->
      <header
        class="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5"
      >
        <div class="min-w-0">
          <h2 id="designer-title" class="card-title">Design &amp; download</h2>
          <p class="truncate text-xs text-fg-subtle">{{ props.resume.label }}</p>
        </div>
        <button class="btn-ghost btn-sm" aria-label="Close" @click="open = false">✕</button>
      </header>

      <div class="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <!-- Controls -->
        <div class="flex min-h-0 flex-col border-line lg:border-r">
          <nav
            class="chip-scroll border-b border-line px-4 py-3 sm:px-5"
            aria-label="Design options"
          >
            <button
              v-for="t in TABS"
              :key="t.id"
              class="chip"
              :class="[tab === t.id ? 'chip-active' : '', t.id === 'preview' ? 'lg:hidden' : '']"
              :aria-pressed="tab === t.id"
              @click="tab = t.id"
            >
              {{ t.label }}
            </button>
          </nav>

          <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
            <!-- Template -->
            <template v-if="tab === 'template'">
              <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <button
                  v-for="t in TEMPLATES"
                  :key="t.id"
                  type="button"
                  class="rounded-lg border p-2 text-left transition-colors"
                  :class="
                    style.template === t.id
                      ? 'border-brand-500 bg-brand-500/10 ring-2 ring-brand-500/30'
                      : 'border-line hover:border-brand-400/40'
                  "
                  :aria-pressed="style.template === t.id"
                  @click="pickTemplate(t.id)"
                >
                  <!-- Mini page mock-up -->
                  <div
                    class="aspect-[1/1.25] overflow-hidden rounded bg-white p-2.5"
                    :class="t.look.font === 'serif' ? 'font-serif' : ''"
                  >
                    <div
                      class="mb-1 h-1.5 w-1/2 rounded-sm"
                      :class="t.look.headerAlign === 'center' ? 'mx-auto' : ''"
                      :style="{ background: t.look.accent }"
                    />
                    <div
                      class="mb-2 h-0.5 w-3/4 rounded-sm bg-neutral-300"
                      :class="t.look.headerAlign === 'center' ? 'mx-auto' : ''"
                    />
                    <div v-for="n in 3" :key="n" class="mb-1.5">
                      <div
                        v-if="t.look.headingStyle === 'band'"
                        class="mb-1 h-1.5 w-full rounded-[1px]"
                        :style="{ background: t.look.accent }"
                      />
                      <template v-else>
                        <div
                          class="h-1 w-1/3 rounded-sm"
                          :class="t.look.headerAlign === 'center' ? 'mx-auto' : ''"
                          :style="{ background: t.look.accent }"
                        />
                        <div
                          v-if="t.look.headingStyle !== 'plain'"
                          class="mt-0.5 h-px w-full"
                          :style="{
                            background:
                              t.look.headingStyle === 'accent-rule' ? t.look.accent : '#a3a3a3',
                          }"
                        />
                      </template>
                      <div
                        v-for="l in t.id === 'compact' ? 3 : 2"
                        :key="l"
                        class="mt-0.5 h-0.5 rounded-sm bg-neutral-300"
                        :style="{ width: `${90 - l * 12}%` }"
                      />
                    </div>
                  </div>
                  <p class="mt-2 text-sm font-medium text-fg">{{ t.name }}</p>
                  <p class="text-xs text-fg-subtle">{{ t.description }}</p>
                </button>
              </div>
              <p v-if="customised" class="text-xs text-fg-subtle">
                You've tweaked {{ templateById(style.template).name }}.
                <button class="link" @click="resetLook">Reset to the template's look</button>
              </p>
            </template>

            <!-- Text & colour -->
            <template v-else-if="tab === 'text'">
              <div>
                <p class="field-label">Accent colour</p>
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    v-for="c in ACCENT_SWATCHES"
                    :key="c.value"
                    type="button"
                    class="size-8 rounded-full border-2 transition-transform hover:scale-110"
                    :class="style.accent === c.value ? 'border-fg' : 'border-transparent'"
                    :style="{ background: c.value }"
                    :title="c.name"
                    :aria-label="c.name"
                    :aria-pressed="style.accent === c.value"
                    @click="style.accent = c.value"
                  />
                  <label class="flex items-center gap-2 text-sm text-fg-muted">
                    <input
                      v-model="style.accent"
                      type="color"
                      class="size-8 cursor-pointer rounded border border-line bg-transparent"
                      aria-label="Custom colour"
                    />
                    Custom
                  </label>
                </div>
                <p class="mt-1 text-xs text-fg-subtle">
                  Used for your name, headings and bullets. Dark colours print best.
                </p>
              </div>
              <div>
                <p class="field-label">Font</p>
                <div class="chip-scroll">
                  <button
                    class="chip"
                    :class="style.font === 'sans' ? 'chip-active' : ''"
                    @click="style.font = 'sans'"
                  >
                    Sans-serif (Helvetica)
                  </button>
                  <button
                    class="chip font-serif"
                    :class="style.font === 'serif' ? 'chip-active' : ''"
                    @click="style.font = 'serif'"
                  >
                    Serif (Times)
                  </button>
                </div>
              </div>
              <div>
                <label class="field-label flex justify-between" for="d-size">
                  <span>Text size</span
                  ><span class="text-fg-subtle">{{ fmt(style.fontSize) }} pt</span>
                </label>
                <input
                  id="d-size"
                  v-model.number="style.fontSize"
                  type="range"
                  class="w-full accent-brand-600"
                  v-bind="LIMITS.fontSize"
                />
              </div>
              <div>
                <label class="field-label flex justify-between" for="d-line">
                  <span>Line spacing</span
                  ><span class="text-fg-subtle">{{ fmt(style.lineHeight, 2) }}×</span>
                </label>
                <input
                  id="d-line"
                  v-model.number="style.lineHeight"
                  type="range"
                  class="w-full accent-brand-600"
                  v-bind="LIMITS.lineHeight"
                />
              </div>
              <label class="flex items-center gap-2 text-sm text-fg-muted">
                <input v-model="style.uppercaseHeadings" type="checkbox" />
                Capital letters for section headings
              </label>
            </template>

            <!-- Layout -->
            <template v-else-if="tab === 'layout'">
              <div>
                <label class="field-label flex justify-between" for="d-margin">
                  <span>Page margins</span
                  ><span class="text-fg-subtle">{{ style.marginMm }} mm</span>
                </label>
                <input
                  id="d-margin"
                  v-model.number="style.marginMm"
                  type="range"
                  class="w-full accent-brand-600"
                  v-bind="LIMITS.marginMm"
                />
              </div>
              <div>
                <label class="field-label flex justify-between" for="d-gap">
                  <span>Space between sections</span
                  ><span class="text-fg-subtle">{{ style.sectionGap }} pt</span>
                </label>
                <input
                  id="d-gap"
                  v-model.number="style.sectionGap"
                  type="range"
                  class="w-full accent-brand-600"
                  v-bind="LIMITS.sectionGap"
                />
              </div>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label class="field-label" for="d-align">Header</label>
                  <select id="d-align" v-model="style.headerAlign" class="input">
                    <option value="left">Left-aligned</option>
                    <option value="center">Centred</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="d-heading">Section headings</label>
                  <select id="d-heading" v-model="style.headingStyle" class="input">
                    <option value="rule">Grey line below</option>
                    <option value="accent-rule">Coloured line below</option>
                    <option value="plain">No line</option>
                    <option value="band">Filled bar</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="d-bullet">Bullet style</label>
                  <select id="d-bullet" v-model="style.bullet" class="input">
                    <option value="•">• Dot</option>
                    <option value="–">– Dash</option>
                    <option value="›">› Arrow</option>
                    <option value="·">· Small dot</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="d-sep">Contact separator</label>
                  <select id="d-sep" v-model="style.contactSeparator" class="input">
                    <option value="|">email | phone</option>
                    <option value="·">email · phone</option>
                    <option value="•">email • phone</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="d-date">Dates</label>
                  <select id="d-date" v-model="style.dateFormat" class="input">
                    <option value="short">Aug 2024</option>
                    <option value="long">August 2024</option>
                    <option value="numeric">08/2024</option>
                    <option value="iso">2024-08</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="d-skills">Skills</label>
                  <select id="d-skills" v-model="style.skillsLayout" class="input">
                    <option value="grouped">Grouped (Technical / Tools / Soft)</option>
                    <option value="inline">One combined list</option>
                  </select>
                </div>
                <div>
                  <label class="field-label" for="d-page">Paper size</label>
                  <select id="d-page" v-model="style.pageSize" class="input">
                    <option value="a4">A4 (Singapore, UK, EU)</option>
                    <option value="letter">US Letter</option>
                  </select>
                </div>
              </div>
              <label class="flex items-start gap-2 text-sm text-fg-muted">
                <input v-model="style.fitOnePage" type="checkbox" class="mt-0.5" />
                <span>
                  Fit on one page
                  <span class="block text-xs text-fg-subtle">
                    Shrinks text, spacing and margins a little (never below a readable size).
                  </span>
                </span>
              </label>
            </template>

            <!-- Preview (small screens; large screens show it alongside) -->
            <template v-else-if="tab === 'preview'">
              <p class="text-xs text-fg-subtle">{{ pages }} page{{ pages === 1 ? '' : 's' }}</p>
              <p v-if="!fits" class="alert-warn">
                Still {{ pages }} pages at the smallest readable size. Hide a section or shorten a
                few bullets.
              </p>
              <iframe
                v-if="previewUrl"
                :src="`${previewUrl}#toolbar=0&navpanes=0&view=FitH`"
                title="Resume PDF preview"
                class="aspect-[1/1.414] w-full rounded-lg border border-line bg-white"
              />
            </template>

            <!-- Sections -->
            <template v-else>
              <p class="text-sm text-fg-subtle">
                Reorder sections, rename their headings, or hide ones you don't need for this
                application. Hidden sections stay in your resume, they just aren't printed.
              </p>
              <ul class="space-y-2">
                <li
                  v-for="(s, i) in style.sections"
                  :key="s.id"
                  class="flex items-center gap-2 rounded-lg border border-line px-2 py-2"
                  :class="s.visible ? '' : 'opacity-60'"
                >
                  <input
                    v-model="s.visible"
                    type="checkbox"
                    :aria-label="`Show ${SECTION_LABELS[s.id]}`"
                  />
                  <input
                    v-model="s.title"
                    class="input min-w-0 flex-1 py-1.5!"
                    maxlength="40"
                    :placeholder="SECTION_LABELS[s.id]"
                    :aria-label="`${SECTION_LABELS[s.id]} heading`"
                  />
                  <button
                    class="btn-ghost btn-sm px-1.5!"
                    :disabled="i === 0"
                    aria-label="Move up"
                    @click="moveSection(i, -1)"
                  >
                    ↑
                  </button>
                  <button
                    class="btn-ghost btn-sm px-1.5!"
                    :disabled="i === style.sections.length - 1"
                    aria-label="Move down"
                    @click="moveSection(i, 1)"
                  >
                    ↓
                  </button>
                </li>
              </ul>
              <button class="btn-ghost btn-sm text-accent" @click="resetSections">
                Reset order and names
              </button>
            </template>
          </div>
        </div>

        <!-- Preview -->
        <div class="hidden min-h-0 flex-col bg-surface-2/40 p-4 lg:flex">
          <div class="mb-2 flex items-center justify-between text-xs text-fg-subtle">
            <span>
              {{ pages }} page{{ pages === 1 ? '' : 's' }}
              <template v-if="style.fitOnePage && scale < 1">
                · shrunk to {{ Math.round(scale * 100) }}%</template
              >
            </span>
            <span>{{ style.pageSize === 'a4' ? 'A4' : 'US Letter' }}</span>
          </div>
          <p v-if="!fits" class="alert-warn mb-2 py-2!">
            Still {{ pages }} pages at the smallest readable size. Hide a section or shorten a few
            bullets.
          </p>
          <p v-if="previewError" class="alert-error mb-2">{{ previewError }}</p>
          <iframe
            v-if="previewUrl"
            :src="`${previewUrl}#toolbar=0&navpanes=0&view=FitH`"
            title="Resume PDF preview"
            class="min-h-0 w-full flex-1 rounded-lg border border-line bg-white"
          />
          <p v-else class="text-sm text-fg-subtle">Rendering…</p>
        </div>
      </div>

      <!-- Footer -->
      <footer
        class="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
      >
        <div class="space-y-1 text-sm text-fg-muted">
          <label v-if="forResume" class="flex items-center gap-2">
            <input v-model="alsoDefault" type="checkbox" />
            Also use this style for my other resumes
          </label>
          <p v-else class="text-xs text-fg-subtle">
            Saved as your default style (used for every resume without its own style).
          </p>
          <button v-if="forResume && ownStyle" class="link text-xs" @click="useDefault">
            Use my default style instead
          </button>
          <p class="text-xs text-fg-subtle lg:hidden">
            {{ pages }} page{{ pages === 1 ? '' : 's' }}
          </p>
        </div>
        <div class="actions">
          <button class="btn-secondary" @click="open = false">Cancel</button>
          <button class="btn-secondary" @click="save">Save style</button>
          <button class="btn-primary" :disabled="busy" @click="saveAndDownload">
            {{ busy ? 'Creating PDF…' : 'Save & download PDF' }}
          </button>
        </div>
      </footer>
    </div>
  </dialog>
  <p v-if="status && !open" class="sr-only" role="status">{{ status }}</p>
</template>
