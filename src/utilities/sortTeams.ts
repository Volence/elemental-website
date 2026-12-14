import { divisionFromRating, divisionRank } from './divisions'

/**
 * Get region priority for sorting (lower number = higher priority)
 */
function getRegionPriority(region?: string | null): number {
  switch (region) {
    case 'NA':
      return 1
    case 'EU': // Legacy support
    case 'EMEA':
      return 2
    case 'SA':
      return 3
    case 'OCE':
      return 4
    case 'SEA':
      return 5
    case 'APAC':
      return 6
    case 'China':
      return 7
    default:
      return 8 // Teams without region go last
  }
}

interface RankedTeam {
  name: string
  region?: string | null
  rating?: string | null
  competitiveRating?: number | null
  currentFaceitLeague?: number | { division?: string | null } | null
}

function division(team: RankedTeam) {
  const league = typeof team.currentFaceitLeague === 'object' ? team.currentFaceitLeague : null
  return divisionRank(league?.division || divisionFromRating(team.rating))
}

function sr(team: RankedTeam) {
  if (team.competitiveRating != null) return team.competitiveRating
  const match = team.rating?.match(/(\d+(?:\.\d+)?)\s*(k?)/i)
  return match ? Number(match[1]) * (match[2] ? 1000 : 1) : 0
}

/** Stable even when Payload returns tied ratings in a different order after an edit. */
export function sortTeams<T extends RankedTeam>(teams: T[]): T[] {
  return [...teams].sort((a, b) =>
    getRegionPriority(a.region) - getRegionPriority(b.region) ||
    division(a) - division(b) ||
    sr(b) - sr(a) ||
    a.name.localeCompare(b.name),
  )
}
