<script setup lang="ts">
// Switches between the dark and soft themes. Shows the theme you'd switch TO.
import { computed } from 'vue'
import { useTheme } from '@/composables/useTheme'

const { theme, toggle } = useTheme()
const label = computed(() =>
  theme.value === 'dark' ? 'Switch to soft mode' : 'Switch to dark mode',
)
</script>

<template>
  <button
    type="button"
    class="inline-flex size-8 items-center justify-center rounded-lg text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
    :aria-label="label"
    :title="label"
    @click="toggle"
  >
    <!-- sun: shown in dark mode -->
    <svg
      v-if="theme === 'dark'"
      class="size-[18px]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path
        d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"
      />
    </svg>
    <!-- moon: shown in soft mode -->
    <svg
      v-else
      class="size-[18px]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  </button>
</template>
