<script setup lang="ts">
// Editable list of one-line items (bullets, highlights, certifications).
// Enter adds an item below, Backspace on an empty item removes it.
import { nextTick, ref } from 'vue'
import { move } from './draft'

const items = defineModel<string[]>({ required: true })
const props = withDefaults(
  defineProps<{ placeholder?: string; addLabel?: string; longAt?: number; marker?: boolean }>(),
  { placeholder: '', addLabel: 'Add bullet', longAt: 220, marker: true },
)

const inputs = ref<HTMLTextAreaElement[]>([])

async function focus(i: number, atEnd = true) {
  await nextTick()
  const el = inputs.value[i]
  if (!el) return
  el.focus()
  if (atEnd) el.setSelectionRange(el.value.length, el.value.length)
}

function add(at = items.value.length) {
  items.value.splice(at, 0, '')
  focus(at)
}

function remove(i: number) {
  items.value.splice(i, 1)
  if (items.value.length) focus(Math.max(0, i - 1))
}

function onKeydown(e: KeyboardEvent, i: number) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    add(i + 1)
  } else if (e.key === 'Backspace' && !items.value[i] && items.value.length > 1) {
    e.preventDefault()
    remove(i)
  }
}

/** Pasting several lines splits them into separate items (bullet characters removed). */
function onPaste(e: ClipboardEvent, i: number) {
  const text = e.clipboardData?.getData('text') ?? ''
  const parts = text
    .split(/\r?\n/)
    .map((s) => s.replace(/^\s*(?:[-*•●▪◦]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
  if (parts.length < 2) return
  e.preventDefault()
  // An empty item is replaced; otherwise the pasted lines go below it.
  const start = items.value[i]?.trim() ? i + 1 : i
  items.value.splice(start, start === i ? 1 : 0, ...parts)
  focus(start + parts.length - 1)
}

function autosize(e: Event) {
  const el = e.target as HTMLTextAreaElement
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}
const vAutosize = {
  mounted: (el: HTMLTextAreaElement) => {
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  },
}
</script>

<template>
  <div class="space-y-1.5">
    <div v-for="(_, i) in items" :key="i" class="group flex items-start gap-1.5">
      <span v-if="props.marker" class="mt-2.5 text-accent select-none" aria-hidden="true">•</span>
      <div class="min-w-0 flex-1">
        <textarea
          :ref="(el) => (inputs[i] = el as HTMLTextAreaElement)"
          v-model="items[i]"
          v-autosize
          rows="1"
          class="input resize-none overflow-hidden leading-snug"
          :placeholder="i === 0 ? props.placeholder : ''"
          @input="autosize"
          @keydown="onKeydown($event, i)"
          @paste="onPaste($event, i)"
        />
        <p v-if="(items[i]?.length ?? 0) > props.longAt" class="mt-0.5 text-xs text-amber-fg">
          {{ items[i]?.length }} characters. Try to keep a bullet to one or two lines.
        </p>
      </div>
      <div
        class="mt-1 flex shrink-0 items-center opacity-60 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <button
          type="button"
          class="btn-ghost btn-sm px-1.5!"
          :disabled="i === 0"
          title="Move up"
          aria-label="Move up"
          @click="move(items, i, -1)"
        >
          ↑
        </button>
        <button
          type="button"
          class="btn-ghost btn-sm px-1.5!"
          :disabled="i === items.length - 1"
          title="Move down"
          aria-label="Move down"
          @click="move(items, i, 1)"
        >
          ↓
        </button>
        <button
          type="button"
          class="btn-danger btn-sm px-1.5!"
          title="Remove"
          aria-label="Remove"
          @click="remove(i)"
        >
          ✕
        </button>
      </div>
    </div>
    <button type="button" class="btn-ghost btn-sm text-accent" @click="add()">
      + {{ props.addLabel }}
    </button>
  </div>
</template>
