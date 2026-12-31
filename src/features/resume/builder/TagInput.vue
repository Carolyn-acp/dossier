<script setup lang="ts">
// Chip input: Enter or comma adds a tag, Backspace on an empty field removes the last one.
// Pasting "a, b, c" adds three tags.
import { ref } from 'vue'

const tags = defineModel<string[]>({ required: true })
const props = withDefaults(
  defineProps<{
    placeholder?: string
    id?: string
    /** Applied to each new tag, e.g. the skills normaliser. */
    normalise?: (s: string) => string
    suggestions?: string[]
  }>(),
  {
    placeholder: 'Type and press Enter',
    id: undefined,
    normalise: undefined,
    suggestions: () => [],
  },
)

const text = ref('')

function addMany(raw: string) {
  for (const part of raw.split(/[,;\n]/)) {
    const clean = part.replace(/\s+/g, ' ').trim()
    const tag = props.normalise ? props.normalise(clean) : clean
    if (tag && !tags.value.some((t) => t.toLowerCase() === tag.toLowerCase())) tags.value.push(tag)
  }
}

function commit() {
  addMany(text.value)
  text.value = ''
}

function onKeydown(e: KeyboardEvent) {
  if ((e.key === 'Enter' || e.key === ',') && !e.isComposing) {
    e.preventDefault()
    commit()
  } else if (e.key === 'Backspace' && !text.value && tags.value.length) {
    tags.value.pop()
  }
}

function onPaste(e: ClipboardEvent) {
  const pasted = e.clipboardData?.getData('text') ?? ''
  if (!/[,;\n]/.test(pasted)) return
  e.preventDefault()
  addMany(pasted)
}

const remaining = () =>
  props.suggestions.filter((s) => !tags.value.some((t) => t.toLowerCase() === s.toLowerCase()))
</script>

<template>
  <div>
    <div
      class="flex min-h-10.5 flex-wrap items-center gap-1.5 rounded-lg border border-line-strong bg-canvas/50 px-2 py-1.5 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/30"
    >
      <span
        v-for="(tag, i) in tags"
        :key="tag"
        class="badge gap-1 bg-brand-500/10 py-1 pr-1 text-accent"
      >
        {{ tag }}
        <button
          type="button"
          class="rounded-full px-1 leading-none hover:bg-brand-500/20"
          :aria-label="`Remove ${tag}`"
          @click="tags.splice(i, 1)"
        >
          ✕
        </button>
      </span>
      <input
        :id="props.id"
        v-model="text"
        class="min-w-32 flex-1 bg-transparent px-1 py-1 text-base text-fg outline-none placeholder:text-fg-faint sm:text-sm"
        :placeholder="tags.length ? '' : props.placeholder"
        @keydown="onKeydown"
        @paste="onPaste"
        @blur="commit"
      />
    </div>
    <div v-if="remaining().length" class="mt-2 flex flex-wrap items-center gap-1.5">
      <span class="text-xs text-fg-subtle">Suggestions:</span>
      <button
        v-for="s in remaining().slice(0, 10)"
        :key="s"
        type="button"
        class="chip py-0.5! text-xs"
        @click="addMany(s)"
      >
        + {{ s }}
      </button>
    </div>
  </div>
</template>
