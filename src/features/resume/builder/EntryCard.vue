<script setup lang="ts">
// Wrapper for one education / experience / project entry: collapsible, reorderable, removable.
import { ref } from 'vue'

const props = defineProps<{ title: string; subtitle?: string; index: number; total: number }>()
const emit = defineEmits<{ up: []; down: []; remove: [] }>()
const open = ref(true)
</script>

<template>
  <div class="rounded-lg border border-line bg-surface-2/40">
    <div class="flex items-center gap-2 px-3 py-2">
      <button
        type="button"
        class="flex min-w-0 flex-1 items-center gap-2 text-left"
        :aria-expanded="open"
        @click="open = !open"
      >
        <span
          class="text-xs text-fg-subtle transition-transform"
          :class="open ? 'rotate-90' : ''"
          aria-hidden="true"
          >▶</span
        >
        <span class="min-w-0">
          <span class="block truncate text-sm font-medium text-fg">{{ props.title }}</span>
          <span v-if="props.subtitle" class="block truncate text-xs text-fg-subtle">{{
            props.subtitle
          }}</span>
        </span>
      </button>
      <div class="flex shrink-0 items-center">
        <button
          type="button"
          class="btn-ghost btn-sm px-1.5!"
          :disabled="props.index === 0"
          title="Move up"
          aria-label="Move up"
          @click="emit('up')"
        >
          ↑
        </button>
        <button
          type="button"
          class="btn-ghost btn-sm px-1.5!"
          :disabled="props.index === props.total - 1"
          title="Move down"
          aria-label="Move down"
          @click="emit('down')"
        >
          ↓
        </button>
        <button type="button" class="btn-danger btn-sm" @click="emit('remove')">Remove</button>
      </div>
    </div>
    <div v-show="open" class="space-y-3 border-t border-line px-3 pt-3 pb-4">
      <slot />
    </div>
  </div>
</template>
