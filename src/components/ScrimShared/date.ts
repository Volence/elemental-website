import { isDateOnly, dueDateAsLocalDate } from '@/utilities/taskDueDate'

// The upload form records a calendar day. Logs without a chosen date
// have an actual upload timestamp and should still show local time.
export function scrimDate(iso: string): Date {
  return isDateOnly(iso) ? dueDateAsLocalDate(iso)! : new Date(iso)
}

export function formatScrimDate(iso: string, withTime = false) {
  return scrimDate(iso).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    ...(withTime && !isDateOnly(iso) ? { hour: 'numeric', minute: '2-digit' } : {}),
  })
}
