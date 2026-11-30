import type { ApplicationStatus } from '@/types/schemas'

export const STATUS_CLASS: Record<ApplicationStatus, string> = {
  saved: 'bg-surface-2 text-fg-muted',
  prepared: 'bg-sky-500/10 text-sky-fg ring-1 ring-sky-500/30',
  reviewed: 'bg-indigo-500/10 text-indigo-fg ring-1 ring-indigo-500/30',
  submitted: 'bg-brand-600 text-white',
  interview: 'bg-emerald-500/10 text-emerald-fg ring-1 ring-emerald-500/30',
  rejected: 'bg-rose-500/10 text-rose-fg ring-1 ring-rose-500/30',
}
