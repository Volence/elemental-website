export interface AvailabilityResponseRecord {
  discordId: string
  discordUsername: string
  discordAvatar?: string
  respondedAt: string
  selections: Record<string, Record<string, 'available' | 'maybe'>>
  notes?: string
  // Manager-managed fields. Set from the schedule page, never by the player
  // submitting availability, so they must survive a re-submit.
  scheduleRole?: string
  scheduleStatus?: string
}

/** Fields only the manager sets; carried over when a player re-submits. */
const MANAGER_FIELDS: (keyof AvailabilityResponseRecord)[] = ['scheduleRole', 'scheduleStatus']

export function mergeAvailabilityResponse(
  existing: Partial<AvailabilityResponseRecord> | undefined,
  incoming: AvailabilityResponseRecord,
): AvailabilityResponseRecord {
  if (!existing) return incoming
  const merged: AvailabilityResponseRecord = { ...incoming }
  for (const key of MANAGER_FIELDS) {
    const value = existing[key]
    if (value !== undefined && value !== null && value !== '') {
      ;(merged as any)[key] = value
    }
  }
  return merged
}

// Managers can assign a role before a player votes. An explicit "not
// available" submission, unlike a role-only record, has a timestamp.
export function hasResponded(response: { respondedAt?: string; selections?: object }) {
  return !!response.respondedAt || Object.keys(response.selections || {}).length > 0
}

export function validSelections(
  value: unknown, dates: string[], slots: { startTime: string }[],
): value is AvailabilityResponseRecord['selections'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([date, day]) =>
    dates.includes(date) && day && typeof day === 'object' && !Array.isArray(day) &&
    Object.entries(day).every(([time, status]) =>
      (slots.length ? slots.some(slot => slot.startTime === time) : /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) &&
      (status === 'available' || status === 'maybe')))
}

export function availabilityRevision(responses: Partial<AvailabilityResponseRecord>[]) {
  return JSON.stringify(responses.map(r => [r.discordId, r.respondedAt, r.scheduleRole, r.scheduleStatus]))
}

export function responsesSinceBuild(calendar: {
  schedule?: { lastUpdated?: string }
  responses?: AvailabilityResponseRecord[]
}) {
  const built = calendar.schedule?.lastUpdated
  if (!built) return []
  return (calendar.responses || []).filter(r => r.respondedAt && Date.parse(r.respondedAt) > Date.parse(built))
}

// The schedule page and its refresh endpoint both include historical weeks.
// Keep the author's note available for editing without showing it to teammates.
export function calendarForViewer<T extends { responses?: unknown } | null>(
  calendar: T, isManager: boolean, discordId?: string,
): T {
  if (!calendar || isManager || !Array.isArray(calendar.responses)) return calendar
  return {
    ...calendar,
    responses: calendar.responses.map(response => {
      if (!response?.notes || (discordId && response.discordId === discordId)) return response
      const copy = { ...response }
      delete copy.notes
      return copy
    }),
  }
}
