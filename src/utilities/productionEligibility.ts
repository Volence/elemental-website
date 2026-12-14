import type { Where } from 'payload'

type TeamState = { active?: boolean | null; faceitEnabled?: boolean | null }

export function retiredFromProduction(team: TeamState) {
  return team.active === false && team.faceitEnabled !== true
}

// Check the current team records before pagination. This also covers games
// imported months before a team retired. No stored scores or bookings change.
function eligibleTeam(field: 'team1Internal' | 'team2Internal' | 'team'): Where[] {
  return [
    { [field]: { exists: false } },
    { [field + '.active']: { not_equals: false } },
    { [field + '.faceitEnabled']: { equals: true } },
  ]
}

export function productionMatchFilter(historyBefore?: Date): Where {
  return {
    or: [
      { status: { not_equals: 'scheduled' } },
      { broadcastAiredAt: { exists: true } },
      ...(historyBefore ? [{ date: { less_than: historyBefore.toISOString() } }] : []),
      {
        and: [
          { or: [{ team1Type: { equals: 'external' } }, ...eligibleTeam('team1Internal')] },
          // The legacy home relationship counts only when no modern side is set.
          {
            or: [
              { team1Type: { equals: 'external' } },
              { team1Internal: { exists: true } },
              ...eligibleTeam('team'),
            ],
          },
          { or: [{ team2Type: { not_equals: 'internal' } }, ...eligibleTeam('team2Internal')] },
        ],
      },
    ],
  }
}
