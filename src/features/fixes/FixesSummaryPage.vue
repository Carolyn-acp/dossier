<script setup lang="ts">
// Feature 3: what's missing across all the jobs you've looked at
// ("you're missing X for most of your matches").
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { errorMessage, listJobGaps, type JobGapEntry } from './data'
import { useFixesStore } from './store'
import { summariseGaps } from './tailor'

const store = useFixesStore()
const entries = ref<JobGapEntry[]>([])
const loading = ref(true)
const error = ref('')

onMounted(async () => {
  let stored: JobGapEntry[] = []
  try {
    stored = await listJobGaps()
  } catch (err) {
    error.value = errorMessage(err)
  }
  // Add results from this session that aren't stored (mock data, unsaved search results).
  const ids = new Set(stored.map((e) => e.jobId))
  entries.value = [...stored, ...store.sessionGaps().filter((e) => !ids.has(e.jobId))]
  loading.value = false
})

const summary = computed(() => summariseGaps(entries.value))
const top = computed(() => summary.value.rows[0])
const expanded = ref<string | null>(null)

const importanceClass: Record<string, string> = {
  high: 'bg-red-100 text-red-800',
  medium: 'bg-amber-100 text-amber-800',
  low: 'bg-gray-100 text-gray-700',
}
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-semibold">What you're missing across jobs</h1>

    <p v-if="loading" class="text-sm text-gray-500">Loading…</p>

    <template v-else>
      <p v-if="error" class="rounded bg-amber-50 p-3 text-sm text-amber-900">
        Couldn't load saved results ({{ error }}). Showing this session only.
      </p>

      <div v-if="!summary.totalJobs" class="rounded border bg-white p-4 text-sm">
        No jobs analysed yet. Open a job and click “Suggest fixes”, then come back here.
        <RouterLink to="/jobs" class="underline">Go to jobs</RouterLink>
      </div>

      <template v-else>
        <section v-if="top" class="rounded border-l-4 border-gray-900 bg-white p-4">
          <p>
            You're missing <span class="font-semibold">{{ top.keyword }}</span> for
            {{ top.jobCount }} of {{ summary.totalJobs }} job{{
              summary.totalJobs === 1 ? '' : 's'
            }}.
          </p>
          <p v-if="summary.rows.length > 1" class="mt-1 text-sm text-gray-600">
            Next most common:
            {{
              summary.rows
                .slice(1, 4)
                .map((r) => `${r.keyword} (${r.jobCount})`)
                .join(', ')
            }}.
          </p>
        </section>

        <section class="rounded border bg-white">
          <table class="w-full text-sm">
            <thead class="border-b text-left text-xs text-gray-500">
              <tr>
                <th class="p-3 font-normal">Keyword</th>
                <th class="p-3 font-normal">Importance</th>
                <th class="w-1/3 p-3 font-normal">Missing for</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="row in summary.rows" :key="row.keyword">
                <tr
                  class="cursor-pointer border-b last:border-0 hover:bg-gray-50"
                  @click="expanded = expanded === row.keyword ? null : row.keyword"
                >
                  <td class="p-3 font-medium">{{ row.keyword }}</td>
                  <td class="p-3">
                    <span
                      :class="['rounded px-1.5 py-0.5 text-xs', importanceClass[row.topImportance]]"
                    >
                      {{ row.topImportance }}
                    </span>
                  </td>
                  <td class="p-3">
                    <div class="flex items-center gap-2">
                      <div class="h-2 flex-1 rounded bg-gray-100">
                        <div
                          class="h-2 rounded bg-gray-800"
                          :style="{ width: `${Math.round(row.share * 100)}%` }"
                        />
                      </div>
                      <span class="w-14 text-right text-xs text-gray-600">
                        {{ row.jobCount }}/{{ summary.totalJobs }}
                      </span>
                    </div>
                  </td>
                </tr>
                <tr v-if="expanded === row.keyword" class="border-b bg-gray-50">
                  <td colspan="3" class="px-3 pb-3">
                    <ul class="space-y-1 pt-1">
                      <li v-for="j in row.jobs" :key="j.jobId">
                        <RouterLink
                          :to="`/jobs/${encodeURIComponent(j.jobId)}/fixes`"
                          class="underline"
                        >
                          {{ j.label }}
                        </RouterLink>
                      </li>
                    </ul>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </section>
      </template>
    </template>
  </div>
</template>
