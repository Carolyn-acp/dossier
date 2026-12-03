<script setup lang="ts">
// Feature 4: application tracker (Saved → Prepared → Reviewed → Submitted → outcome).
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { ApplicationStatus } from '@/types/schemas'
import { useApplicationsStore } from './store'
import { isExpired, isSent, STATUS_LABEL, STATUSES } from './status'
import { STATUS_CLASS } from './statusStyle'

const store = useApplicationsStore()
const loading = ref(!store.loaded)
const filter = ref<ApplicationStatus | 'all'>('all')

onMounted(async () => {
  await store.load(true)
  loading.value = false
})

const counts = computed(() => {
  const c = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<ApplicationStatus, number>
  for (const e of store.entries) c[e.app.status]++
  return c
})

const visible = computed(() =>
  filter.value === 'all'
    ? store.entries
    : store.entries.filter((e) => e.app.status === filter.value),
)

const nextStep: Record<ApplicationStatus, string> = {
  saved: 'Prepare',
  prepared: 'Review',
  reviewed: 'Submit',
  submitted: 'Open',
  interview: 'Open',
  rejected: 'Open',
}

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleDateString() : '')
</script>

<template>
  <div class="space-y-6">
    <div class="page-header">
      <div>
        <h1 class="page-title">Applications</h1>
        <p class="page-subtitle">
          Dossier never submits for you. You review each application, then apply on the employer's
          own page.
        </p>
      </div>
    </div>

    <p v-if="loading" class="text-sm text-fg-subtle">Loading…</p>

    <template v-else>
      <p v-if="store.loadError" class="alert-warn">
        Couldn't load saved applications ({{ store.loadError }}). Showing ones on this device only.
      </p>

      <!-- Status filter -->
      <div class="chip-scroll" role="group" aria-label="Filter by status">
        <button class="chip" :class="filter === 'all' ? 'chip-active' : ''" @click="filter = 'all'">
          All
          <span class="text-xs opacity-70">{{ store.entries.length }}</span>
        </button>
        <button
          v-for="s in STATUSES"
          :key="s"
          class="chip"
          :class="filter === s ? 'chip-active' : ''"
          @click="filter = s"
        >
          {{ STATUS_LABEL[s] }}
          <span class="text-xs opacity-70">{{ counts[s] }}</span>
        </button>
      </div>

      <div v-if="!store.entries.length" class="card py-10 text-center">
        <p class="font-medium text-fg">No applications yet</p>
        <p class="mt-1 text-sm text-fg-subtle">
          Find a job, review the fix suggestions, then click “Prepare application”.
        </p>
        <RouterLink to="/jobs" class="btn-primary mt-4">Find jobs</RouterLink>
      </div>
      <p v-else-if="!visible.length" class="card text-center text-sm text-fg-subtle">
        Nothing is {{ STATUS_LABEL[filter as ApplicationStatus].toLowerCase() }}.
      </p>

      <ul class="space-y-3">
        <li v-for="e in visible" :key="e.app.id">
          <RouterLink
            :to="`/applications/${e.app.id}`"
            class="card group flex items-center gap-4 transition-all hover:border-brand-400/40 hover:bg-surface-2/50"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-start justify-between gap-3">
                <div class="line-clamp-2 leading-snug font-semibold text-fg">{{ e.job.title }}</div>
                <span :class="['badge mt-px shrink-0', STATUS_CLASS[e.app.status]]">
                  {{ STATUS_LABEL[e.app.status] }}
                </span>
              </div>
              <div class="mt-0.5 truncate text-sm text-fg-subtle">
                {{ e.job.company || 'Unknown company' }} · {{ e.resume?.label ?? 'Resume missing' }}
              </div>
              <div class="mt-2 flex flex-wrap gap-2 text-xs">
                <span
                  v-if="isExpired(e.job) && !isSent(e.app)"
                  class="badge bg-rose-500/10 text-rose-fg"
                >
                  Closed {{ fmt(e.job.expiresAt) }}
                </span>
                <span v-if="e.local" class="badge bg-surface-2 text-fg-subtle"
                  >On this device only</span
                >
                <span class="py-0.5 text-fg-faint">
                  {{
                    e.app.submittedAt
                      ? `Submitted ${fmt(e.app.submittedAt)}`
                      : `Updated ${fmt(e.app.updatedAt)}`
                  }}
                </span>
              </div>
            </div>
            <span
              class="hidden w-20 shrink-0 text-right text-sm font-medium text-accent sm:inline"
              >{{ nextStep[e.app.status] }} →</span
            >
          </RouterLink>
        </li>
      </ul>
    </template>
  </div>
</template>
