<script setup lang="ts">
// Confirmation for deleting a saved resume. Shows what else is affected first, and explains
// what to do when an application still uses the resume (the database blocks that delete).
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { errorMessage } from '@/features/fixes/data'
import { deleteResume, getDeleteImpact, type DeleteImpact } from './data'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ resume: { id: string; label: string } }>()
const emit = defineEmits<{ deleted: [id: string] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const impact = ref<DeleteImpact | null>(null)
const loading = ref(false)
const deleting = ref(false)
const error = ref('')

watch(
  open,
  async (isOpen) => {
    if (!isOpen) {
      if (dialog.value?.open) dialog.value.close()
      return
    }
    if (!dialog.value?.open) dialog.value?.showModal()
    impact.value = null
    error.value = ''
    loading.value = true
    try {
      impact.value = await getDeleteImpact(props.resume.id)
    } catch (err) {
      error.value = `Could not check what uses this resume: ${errorMessage(err)}`
    } finally {
      loading.value = false
    }
  },
  { flush: 'post' },
)

async function confirm() {
  deleting.value = true
  error.value = ''
  try {
    await deleteResume(props.resume.id)
    emit('deleted', props.resume.id)
    open.value = false
  } catch (err) {
    error.value = errorMessage(err)
    // Something changed since we checked (e.g. an application was just created): re-check.
    impact.value = await getDeleteImpact(props.resume.id).catch(() => impact.value)
  } finally {
    deleting.value = false
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What the delete affects, as plain sentences. */
const summary = computed(() => {
  const i = impact.value
  if (!i) return ''
  const alsoDeleted = [
    i.matches && plural(i.matches, 'saved job match score'),
    i.fixSuggestions &&
      `${plural(i.fixSuggestions, 'fix suggestion')} (including any cover letters written there)`,
  ].filter(Boolean)
  let text = 'This permanently deletes the resume and the layout style saved for it in this browser'
  text += alsoDeleted.length ? `, along with ${alsoDeleted.join(' and ')}.` : '.'
  const copies = i.tailoredCopies
  if (copies.length) {
    const names = copies.map((c) => `“${c.label}”`).join(', ')
    text +=
      copies.length === 1
        ? ` The tailored copy made from it, ${names}, will be kept as a base resume.`
        : ` The ${copies.length} tailored copies made from it (${names}) will be kept as base resumes.`
  }
  return `${text} This can't be undone.`
})
const STATUS: Record<string, string> = {
  saved: 'Saved',
  prepared: 'Prepared',
  reviewed: 'Reviewed',
  submitted: 'Submitted',
  rejected: 'Rejected',
  interview: 'Interview',
}
</script>

<template>
  <dialog
    ref="dialog"
    class="m-auto w-[min(92vw,30rem)] rounded-xl bg-transparent p-0 backdrop:bg-black/60"
    aria-labelledby="delete-title"
    @close="open = false"
    @cancel.prevent="!deleting && (open = false)"
  >
    <div v-if="open" class="space-y-4 rounded-xl border border-line bg-surface p-5 text-fg">
      <h2 id="delete-title" class="card-title">Delete “{{ props.resume.label }}”?</h2>

      <p v-if="loading" class="text-sm text-fg-subtle">Checking what uses this resume…</p>

      <!-- Blocked: applications still send this resume -->
      <template v-else-if="impact?.applications.length">
        <p class="alert-warn">
          This resume can't be deleted yet: it's attached to
          {{ plural(impact.applications.length, 'application') }}.
        </p>
        <ul class="space-y-1.5">
          <li v-for="a in impact.applications" :key="a.id">
            <RouterLink
              :to="`/applications/${a.id}`"
              class="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm hover:border-brand-400/40"
              @click="open = false"
            >
              <span class="min-w-0 truncate">
                <span class="font-medium text-fg">{{ a.jobTitle }}</span>
                <span v-if="a.company" class="text-fg-subtle"> · {{ a.company }}</span>
              </span>
              <span class="badge shrink-0 bg-surface-2 text-fg-muted">{{
                STATUS[a.status] ?? a.status
              }}</span>
            </RouterLink>
          </li>
        </ul>
        <p class="text-sm text-fg-subtle">
          Open each one and choose a different resume, or delete the application. Applications
          you've already submitted keep the exact resume you sent, so those can only be removed by
          deleting the application.
        </p>
        <div class="actions justify-end">
          <button class="btn-secondary" @click="open = false">Close</button>
        </div>
      </template>

      <!-- Can delete -->
      <template v-else-if="impact">
        <p class="text-sm text-fg-muted">{{ summary }}</p>
        <p v-if="error" class="alert-error">{{ error }}</p>
        <div class="actions justify-end">
          <button class="btn-secondary" :disabled="deleting" @click="open = false">Cancel</button>
          <button
            class="btn-primary bg-red-600! shadow-red-900/25! hover:bg-red-500!"
            :disabled="deleting"
            @click="confirm"
          >
            {{ deleting ? 'Deleting…' : 'Delete resume' }}
          </button>
        </div>
      </template>

      <template v-else>
        <p v-if="error" class="alert-error">{{ error }}</p>
        <div class="actions justify-end">
          <button class="btn-secondary" @click="open = false">Close</button>
        </div>
      </template>
    </div>
  </dialog>
</template>
