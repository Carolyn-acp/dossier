<script setup lang="ts">
// "Download PDF" (uses the resume's saved style) + "Customise layout" (opens the designer).
import { ref } from 'vue'
import type { ParsedResume } from '@/types/schemas'
import type { ResumeStyle } from '@/lib/resumeStyle'
import { useResumePdf } from '@/composables/useResumePdf'
import ResumeDesigner from './ResumeDesigner.vue'

const props = withDefaults(
  defineProps<{ resume: ParsedResume; small?: boolean; canSaveForResume?: boolean }>(),
  { small: true, canSaveForResume: true },
)
const emit = defineEmits<{ styleSaved: [style: ResumeStyle] }>()

const pdf = useResumePdf()
const designing = ref(false)
const size = () => (props.small ? 'btn-sm' : '')
</script>

<template>
  <button
    class="btn-secondary"
    :class="size()"
    :disabled="pdf.busy.value"
    @click="pdf.download(props.resume)"
  >
    {{ pdf.busy.value ? 'Creating PDF…' : 'Download PDF' }}
  </button>
  <button
    class="btn-secondary"
    :class="size()"
    title="Choose a template and adjust fonts, spacing and sections"
    @click="designing = true"
  >
    Customise layout
  </button>
  <p v-if="pdf.error.value" class="alert-error basis-full">{{ pdf.error.value }}</p>
  <ResumeDesigner
    v-model:open="designing"
    :resume="props.resume"
    :can-save-for-resume="props.canSaveForResume"
    @saved="emit('styleSaved', $event)"
  />
</template>
