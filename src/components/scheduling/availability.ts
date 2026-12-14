import type { Absence } from './types'

type Leave = Pick<Absence, 'type' | 'discordId' | 'startDate' | 'endDate'>

export function isAbsent(absences: Leave[], discordId: string, date?: string) {
  if (!date || !discordId) return false
  const day = date.slice(0, 10)
  return absences.some(a => a.type === 'absence' && a.discordId === discordId &&
    a.startDate.slice(0, 10) <= day && day <= a.endDate.slice(0, 10))
}

// A later absence overrides saved votes. Leave the votes intact in storage so
// cancelling the absence restores the player's original selections.
export function availableResponses<T extends { discordId: string; selections?: Record<string, unknown> }>(
  responses: T[], absences: Leave[],
) {
  if (!absences.length) return responses
  return responses.map(r => ({
    ...r,
    selections: Object.fromEntries(Object.entries(r.selections || {}).filter(([date]) => !isAbsent(absences, r.discordId, date))),
  }))
}
