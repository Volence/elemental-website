import type { FaceitSeason } from '@/payload-types'
import { relId } from './productionCoverage'

// Read newest first. An archived regular season may still have a live bracket,
// but it must never supply playoffs for another season.
export function currentSeasons(seasons: FaceitSeason[]) {
  const current = new Map<number, FaceitSeason>()
  const seen = new Set<number>()
  for (const season of seasons) {
    const team = relId(season.team)
    if (!team || current.get(team)?.isActive) continue
    if (season.isActive || (!seen.has(team) && season.inPlayoffs && !season.hideHistoricalData)) {
      current.set(team, season)
    }
    seen.add(team)
  }
  return current
}

export function placement(standings: FaceitSeason['standings']) {
  const { currentRank, rankEnd, matchesPlayed, wins, losses, ties } = standings ?? {}
  const played = (matchesPlayed ?? 0) > 0 || (wins ?? 0) + (losses ?? 0) + (ties ?? 0) > 0
  const rank = played && currentRank && currentRank > 0 ? currentRank : null
  return { rank, tied: !!(rank && rankEnd && rankEnd > rank) }
}

export function discordRank(standings: FaceitSeason['standings']) {
  const { rank, tied } = placement(standings)
  if (!rank) return 'Pending'
  return (
    (tied ? 'Tied ' : '') +
    '**#' +
    rank +
    '**' +
    (standings?.totalTeams ? ' of ' + standings.totalTeams : '')
  )
}
