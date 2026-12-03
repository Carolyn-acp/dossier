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
  high: 'bg-rose-500/10 text-rose-fg ring-1 ring-rose-500/30',
  medium: 'bg-amber-500/10 text-amber-fg ring-1 ring-amber-500/30',
  low: 'bg-surface-2 text-fg-muted',
}
</script>

<template>
  <div class="space-y-6">
    <div class="page-header">
      <div>
        <h1 class="page-title">What you're missing across jobs</h1>
        <p class="page-subtitle">The gaps that come up most often in the jobs you've analysed.</p>
      </div>
    </div>

    <p v-if="loading" class="text-sm text-fg-subtle">Loading…</p>

    <template v-else>
      <p v-if="error" class="alert-warn">
        Couldn't load saved results ({{ error }}). Showing this session only.
      </p>

      <div v-if="!summary.totalJobs" class="card py-10 text-center">
        <p class="font-medium text-fg">No jobs analysed yet</p>
        <p class="mt-1 text-sm text-fg-subtle">
          Open a job, click “Suggest fixes”, then come back here.
        </p>
        <RouterLink to="/jobs" class="btn-primary mt-4">Find jobs</RouterLink>
      </div>

      <template v-else>
        <section v-if="top" class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div
            class="card border-brand-500/30 bg-gradient-to-br from-brand-700 to-brand-900 text-white sm:col-span-2"
          >
            <p class="text-sm text-brand-100">Biggest gap</p>
            <p class="mt-1 text-lg leading-snug sm:text-xl">
              You're missing <span class="font-semibold">{{ top.keyword }}</span> for
              {{ top.jobCount }} of {{ summary.totalJobs }} job{{
                summary.totalJobs === 1 ? '' : 's'
              }}.
            </p>
            <p v-if="summary.rows.length > 1" class="mt-2 text-sm text-brand-100">
              Next most common:
              {{
                summary.rows
                  .slice(1, 4)
                  .map((r) => `${r.keyword} (${r.jobCount})`)
                  .join(', ')
              }}.
            </p>
          </div>
          <div
            class="card flex items-center justify-between sm:flex-col sm:items-start sm:justify-center"
          >
            <p class="text-sm text-fg-subtle">Jobs analysed</p>
            <p class="text-2xl font-semibold text-fg tabular-nums sm:text-3xl">
              {{ summary.totalJobs }}
            </p>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title">Your jobs</h2>
          <ul class="mt-2 -mb-2 divide-y divide-line">
            <li v-for="e in entries" :key="e.jobId">
              <RouterLink
                :to="`/jobs/${encodeURIComponent(e.jobId)}/fixes`"
                class="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-surface-2/60"
              >
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-medium text-fg">{{ e.jobTitle }}</p>
                  <p class="text-xs text-fg-subtle">
                    {{ e.company }} · {{ e.missing.size }} missing keyword{{
                      e.missing.size === 1 ? '' : 's'
                    }}
                  </p>
                </div>
                <span class="shrink-0 text-sm font-medium text-accent">
                  <span class="hidden sm:inline">View fixes </span>→
                </span>
              </RouterLink>
            </li>
          </ul>
        </section>

        <section class="card overflow-hidden p-0">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-surface-2 text-left">
                <tr>
                  <th class="section-label px-3 py-3 sm:px-5">Keyword</th>
                  <th class="section-label px-3 py-3 sm:px-5">Importance</th>
                  <th class="section-label px-3 py-3 text-right sm:w-2/5 sm:px-5 sm:text-left">
                    <span class="sm:hidden">Jobs</span
                    ><span class="hidden sm:inline">Missing for</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <template v-for="row in summary.rows" :key="row.keyword">
                  <tr
                    class="cursor-pointer transition-colors hover:bg-brand-500/10"
                    @click="expanded = expanded === row.keyword ? null : row.keyword"
                  >
                    <td class="px-3 py-3 font-medium whitespace-nowrap text-fg sm:px-5">
                      <span class="mr-1 inline-block w-3 text-fg-faint">{{
                        expanded === row.keyword ? '▾' : '▸'
                      }}</span>
                      {{ row.keyword }}
                    </td>
                    <td class="px-3 py-3 sm:px-5">
                      <span :class="['badge capitalize', importanceClass[row.topImportance]]">
                        {{ row.topImportance }}
                      </span>
                    </td>
                    <td class="px-3 py-3 sm:px-5">
                      <div class="flex items-center justify-end gap-3 sm:justify-start">
                        <div
                          class="hidden h-2 flex-1 overflow-hidden rounded-full bg-surface-2 sm:block"
                        >
                          <div
                            class="h-2 rounded-full bg-brand-500"
                            :style="{ width: `${Math.round(row.share * 100)}%` }"
                          />
                        </div>
                        <span class="text-right text-xs text-fg-subtle tabular-nums sm:w-12">
                          {{ row.jobCount }}/{{ summary.totalJobs }}
                        </span>
                      </div>
                    </td>
                  </tr>
                  <tr v-if="expanded === row.keyword" class="bg-surface-2/60">
                    <td colspan="3" class="pt-1 pr-3 pb-3 pl-8 sm:pr-5 sm:pl-10">
                      <ul class="space-y-1">
                        <li v-for="j in row.jobs" :key="j.jobId">
                          <RouterLink
                            :to="`/jobs/${encodeURIComponent(j.jobId)}/fixes`"
                            class="link text-sm"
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
          </div>
        </section>
      </template>
    </template>
  </div>
</template>
