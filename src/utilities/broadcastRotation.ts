import type { ScheduleMatch } from './productionSchedulePost'

export type Broadcast = ScheduleMatch & {
  status?: string
  broadcastAiredAt?: string | null
}

export type Rotation = {
  id: number
  name: string
  region?: string | null
  lastAired: string | null
  lastScheduled: string | null
  total: number
  planned: { id: number; date: string }[]
}

export function internalTeams(m: ScheduleMatch) {
  const sides = [
    m.team1Type !== 'external' && (m.team1Internal || m.team),
    m.team2Type !== 'external' && m.team2Internal,
  ]
  const ids = sides.map((t) => (typeof t === 'number' ? t : t && t.id))
  return [...new Set(ids.filter((id): id is number => typeof id === 'number'))]
}

const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function dayNumber(date: Date) {
  const parts = calendar.formatToParts(date)
  const value = (key: string) => Number(parts.find((p) => p.type === key)?.value)
  return Date.UTC(value('year'), value('month') - 1, value('day')) / 86400000
}

export function rotationStatus(team: Rotation, now: Date) {
  if (!team.lastAired) return team.lastScheduled ? 'Unverified' : 'Never'
  const age = daysSince(team.lastAired, now)
  return age > 30 ? 'Due' : age > 14 ? 'Aging' : 'Recent'
}

export function daysSince(date: string, now: Date) {
  return Math.max(0, dayNumber(now) - dayNumber(new Date(date)))
}

export function buildRotation(
  teams: Pick<Rotation, 'id' | 'name' | 'region'>[],
  matches: Broadcast[],
  now: Date,
) {
  const map = new Map<number, Rotation>()
  for (const team of teams)
    map.set(team.id, {
      id: team.id,
      name: team.name,
      region: team.region,
      lastAired: null,
      lastScheduled: null,
      total: 0,
      planned: [],
    })
  for (const m of matches) {
    if (m.status === 'cancelled') continue
    for (const id of internalTeams(m)) {
      const row = map.get(id)
      if (!row) continue
      if (m.broadcastAiredAt && Date.parse(m.broadcastAiredAt) <= now.getTime()) {
        row.total++
        if (!row.lastAired || Date.parse(m.broadcastAiredAt) > Date.parse(row.lastAired))
          row.lastAired = m.broadcastAiredAt
      } else if (m.productionWorkflow?.includeInSchedule) {
        if (Date.parse(m.date) < now.getTime()) {
          if (!row.lastScheduled || Date.parse(m.date) > Date.parse(row.lastScheduled))
            row.lastScheduled = m.date
        } else if (
          m.status === 'scheduled' &&
          !m.productionWorkflow.isArchived &&
          ['partial', 'full'].includes(m.productionWorkflow.coverageStatus ?? '')
        ) {
          row.planned.push({ id: m.id, date: m.date })
        }
      }
    }
  }
  for (const row of map.values())
    row.planned.sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
  return Array.from(map.values()).sort(
    (a, b) => waitRank(b) - waitRank(a) || a.name.localeCompare(b.name),
  )
}

// Unknown historical bookings cannot be ranked as confirmed broadcasts.
export function waitRank(row: Rotation) {
  return row.lastAired ? -Date.parse(row.lastAired) : row.lastScheduled ? -Infinity : Infinity
}
