import { nowInTimezone } from '@/utilities/socialMediaDigest'

// Interpret a calendar date and HH:mm as wall time in the team's zone.
// Resolve the offset at the slot itself, including when DST changes that day.
export function slotTimestamp(date: string, time: string, zone: string): number | null {
  const wall = Date.parse(`${date}T${time}:00Z`)
  if (!Number.isFinite(wall)) return null
  let instant = wall
  for (let i = 0; i < 3; i++) {
    const { dateKey, hhmm } = nowInTimezone(zone, new Date(instant))
    if (dateKey === date && hhmm === time) return instant / 1000
    instant += wall - Date.parse(`${dateKey}T${hhmm}:00Z`)
  }
  return null
}
