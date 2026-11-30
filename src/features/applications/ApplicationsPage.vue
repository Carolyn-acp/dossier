<script setup lang="ts">
// The app never submits anything. The user applies on the employer's site themselves, then
// confirms here. "submitted" requires reviewed_at (also enforced by a DB trigger).
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { supabase } from '@/lib/supabase'
import type { ApplicationStatus } from '@/types/schemas'

interface Row {
  id: string
  status: ApplicationStatus
  notes: string | null
  reviewed_at: string | null
  submitted_at: string | null
  updated_at: string
  jobs: { id: string; title: string; company: string; location: string; apply_url: string } | null
  resumes: { label: string } | null
}

const rows = ref<Row[]>([])
const loading = ref(true)
const error = ref('')

async function load() {
  loading.value = true
  const { data, error: err } = await supabase
    .from('applications')
    .select(
      'id,status,notes,reviewed_at,submitted_at,updated_at,jobs(id,title,company,location,apply_url),resumes(label)',
    )
    .order('updated_at', { ascending: false })
    .returns<Row[]>()
  if (err) error.value = err.message
  else rows.value = data ?? []
  loading.value = false
}

async function update(row: Row, patch: Record<string, unknown>) {
  error.value = ''
  const { error: err } = await supabase.from('applications').update(patch).eq('id', row.id)
  if (err) error.value = err.message
  else await load()
}

const markReviewed = (r: Row) =>
  update(r, { status: 'reviewed', reviewed_at: new Date().toISOString() })

function markSubmitted(r: Row) {
  if (!confirm('Confirm you have submitted this application yourself on the employer site?')) return
  return update(r, { status: 'submitted', submitted_at: new Date().toISOString() })
}

async function remove(r: Row) {
  if (!confirm('Remove this application?')) return
  const { error: err } = await supabase.from('applications').delete().eq('id', r.id)
  if (err) error.value = err.message
  else await load()
}

const badge: Record<ApplicationStatus, string> = {
  saved: 'bg-gray-100 text-gray-700',
  prepared: 'bg-blue-100 text-blue-700',
  reviewed: 'bg-yellow-100 text-yellow-800',
  submitted: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
  interview: 'bg-purple-100 text-purple-700',
}

onMounted(load)
</script>

<template>
  <h1 class="mb-4 text-2xl font-semibold">Applications</h1>
  <p v-if="error" class="mb-4 text-sm text-red-600">{{ error }}</p>
  <p v-if="loading" class="text-sm text-gray-500">Loading…</p>
  <p v-else-if="!rows.length" class="text-sm text-gray-500">
    No applications yet. Search on the
    <RouterLink to="/jobs" class="underline">Jobs page</RouterLink>
    and click “Save to applications”.
  </p>

  <ul class="space-y-3">
    <li v-for="r in rows" :key="r.id" class="rounded border bg-white p-4">
      <div class="flex items-start justify-between gap-3">
        <div>
          <div class="font-medium">{{ r.jobs?.title }} — {{ r.jobs?.company }}</div>
          <div class="text-sm text-gray-500">
            {{ r.jobs?.location }} · resume: {{ r.resumes?.label }}
          </div>
        </div>
        <span class="rounded px-2 py-0.5 text-xs" :class="badge[r.status]">{{ r.status }}</span>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <a v-if="r.jobs" :href="r.jobs.apply_url" target="_blank" rel="noopener" class="underline">
          Open posting ↗
        </a>
        <RouterLink v-if="r.jobs" :to="`/jobs/${r.jobs.id}/fixes`" class="underline">
          Suggest fixes
        </RouterLink>

        <button
          v-if="r.status === 'saved' || r.status === 'prepared'"
          class="rounded border px-3 py-1"
          @click="markReviewed(r)"
        >
          I’ve reviewed this
        </button>
        <button
          v-if="r.status === 'reviewed'"
          class="rounded bg-black px-3 py-1 text-white"
          @click="markSubmitted(r)"
        >
          I submitted it
        </button>
        <template v-if="r.status === 'submitted'">
          <button class="rounded border px-3 py-1" @click="update(r, { status: 'interview' })">
            Got interview
          </button>
          <button class="rounded border px-3 py-1" @click="update(r, { status: 'rejected' })">
            Rejected
          </button>
        </template>
        <button class="ml-auto text-gray-500 underline" @click="remove(r)">Remove</button>
      </div>
    </li>
  </ul>
</template>
