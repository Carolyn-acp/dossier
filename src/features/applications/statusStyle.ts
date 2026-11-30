import type { ApplicationStatus } from '@/types/schemas'

export const STATUS_CLASS: Record<ApplicationStatus, string> = {
  saved: 'bg-gray-100 text-gray-700',
  prepared: 'bg-blue-100 text-blue-800',
  reviewed: 'bg-violet-100 text-violet-800',
  submitted: 'bg-green-100 text-green-800',
  interview: 'bg-amber-100 text-amber-800',
  rejected: 'bg-red-100 text-red-800',
}
