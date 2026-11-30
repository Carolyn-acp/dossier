<script setup lang="ts">
// Dossier mark: a folder holding a document, with a check for "reviewed before you send".
// Same artwork as public/favicon.svg; keep them in sync.
withDefaults(defineProps<{ size?: number }>(), { size: 28 })
const id = `dossier-logo-${Math.random().toString(36).slice(2, 8)}`
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label="Dossier"
  >
    <defs>
      <linearGradient :id="id" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
        <stop stop-color="#2f5fcf" />
        <stop offset="1" stop-color="#13265a" />
      </linearGradient>
    </defs>
    <rect width="32" height="32" rx="8" :fill="`url(#${id})`" />
    <!-- folder back with tab -->
    <path
      d="M7 11.5A1.5 1.5 0 0 1 8.5 10h4.4l1.6 1.8h8.9A1.6 1.6 0 0 1 25 13.4V22a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-10.5Z"
      fill="#fff"
      fill-opacity=".35"
    />
    <!-- document peeking out -->
    <rect x="10" y="7" width="12" height="10" rx="1.4" fill="#fff" fill-opacity=".85" />
    <path
      d="M12.5 10h7M12.5 12.4h4.5"
      stroke="#1e45a8"
      stroke-opacity=".5"
      stroke-width="1.2"
      stroke-linecap="round"
    />
    <!-- folder front -->
    <path
      d="M7 15.2A1.7 1.7 0 0 1 8.7 13.5h14.6a1.7 1.7 0 0 1 1.7 1.7V22a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-6.8Z"
      fill="#fff"
    />
    <!-- check -->
    <path
      d="m12.8 18.9 2.2 2.2 4.3-4.6"
      stroke="#1e45a8"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
