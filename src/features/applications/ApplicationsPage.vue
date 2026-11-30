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
    <h1 class="text-2xl font-semibold">Applications</h1>

    <p class="text-sm text-gray-600">
      Dossier never submits for you. Each application is reviewed by you, then you apply on the
      employer's own page.
    </p>

    <p v-if="loading" class="text-sm text-gray-500">Loading…</p>

    <template v-else>
      <p v-if="store.loadError" class="rounded bg-amber-50 p-3 text-sm text-amber-900">
        Couldn't load saved applications ({{ store.loadError }}). Showing ones on this device only.
      </p>

      <!-- Status filter -->
      <div class="flex flex-wrap gap-2 text-sm">
        <button
          class="rounded-full border px-3 py-1"
          :class="filter === 'all' ? 'border-gray-900 bg-gray-900 text-white' : 'bg-white'"
          @click="filter = 'all'"
        >
          All {{ store.entries.length }}
        </button>
        <button
          v-for="s in STATUSES"
          :key="s"
          class="rounded-full border px-3 py-1"
          :class="filter === s ? 'border-gray-900 bg-gray-900 text-white' : 'bg-white'"
          @click="filter = s"
        >
          {{ STATUS_LABEL[s] }} {{ counts[s] }}
        </button>
      </div>

      <div v-if="!store.entries.length" class="rounded border bg-white p-4 text-sm">
        No applications yet. Open a job's
        <RouterLink to="/jobs" class="underline">fix suggestions</RouterLink> and click “Prepare
        application”.
      </div>
      <p v-else-if="!visible.length" class="text-sm text-gray-500">
        Nothing is {{ STATUS_LABEL[filter as ApplicationStatus].toLowerCase() }}.
      </p>

      <ul class="space-y-2">
        <li v-for="e in visible" :key="e.app.id">
          <RouterLink
            :to="`/applications/${e.app.id}`"
            class="flex items-center gap-4 rounded border bg-white p-4 hover:border-gray-400"
          >
            <div class="min-w-0 flex-1">
              <div class="truncate font-medium">{{ e.job.title }}</div>
              <div class="truncate text-sm text-gray-500">
                {{ e.job.company || 'Unknown company' }} · {{ e.resume?.label ?? 'Resume missing' }}
              </div>
              <div class="mt-1 flex flex-wrap gap-2 text-xs">
                <span v-if="isExpired(e.job) && !isSent(e.app)" class="text-red-700">
                  Closed {{ fmt(e.job.expiresAt) }}
                </span>
                <span v-if="e.local" class="text-gray-500">On this device only</span>
                <span class="text-gray-400">
                  {{
                    e.app.submittedAt
                      ? `Submitted ${fmt(e.app.submittedAt)}`
                      : `Updated ${fmt(e.app.updatedAt)}`
                  }}
                </span>
              </div>
            </div>
            <span :class="['rounded px-2 py-0.5 text-xs', STATUS_CLASS[e.app.status]]">
              {{ STATUS_LABEL[e.app.status] }}
            </span>
            <span class="w-16 text-right text-sm text-gray-600"
              >{{ nextStep[e.app.status] }} →</span
            >
          </RouterLink>
        </li>
      </ul>
    </template>
  </div>
</template>
