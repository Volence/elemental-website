import { Prisma } from '../../../generated/prisma/client'
import { finalStats } from '@/lib/scrim-parser/final-stats'
/**
 * Scrim data access functions.
 * These query the scrim_player_stats table for final-round aggregated stats,
 * which are needed by the stat calculator and analytics.
 *
 * Ported from parsertime's scrim-dto.tsx - stripped of React cache() wrapper
 * and next-intl dependencies.
 */

import prisma from '@/lib/prisma'
import { getRoleForHero } from './heroes'
import { mapPlayedAt } from './hero-era'

/** Priority ordering: Tank > Damage > Support */
const heroPriority: Record<string, number> = {
  Tank: 0,
  Damage: 1,
  Support: 2,
}

/**
 * Get all player stats from the final round of a map.
 * Returns deduplicated, sorted by team → role → name.
 */
export async function getFinalRoundStats(mapId: number) {
  const rows = await finalStats(Prisma.sql`ps."mapDataId" = ${mapId}`)
  const playedAt = await mapPlayedAt(mapId)
  return rows
    // Overwatch emits a final player_stat snapshot for every hero a player
    // touched, including heroes hovered or swapped through with no play time.
    // Those 0-time rows have all-zero stats and only clutter the per-hero
    // tables, so drop them.
    .filter((r) => r.hero_time_played > 0)
    .sort((a, b) => a.player_name.localeCompare(b.player_name))
    .sort(
      (a, b) =>
        (heroPriority[getRoleForHero(a.player_hero, playedAt)] ?? 3) -
        (heroPriority[getRoleForHero(b.player_hero, playedAt)] ?? 3)
    )
    .sort((a, b) => a.player_team.localeCompare(b.player_team))
}

/**
 * Get final round stats for a specific player on a map.
 */
export async function getPlayerFinalStats(mapId: number, playerName: string) {
  return finalStats(Prisma.sql`ps."mapDataId" = ${mapId} AND ps.player_name = ${playerName}`)
}

export type PlayerStatRow = Awaited<ReturnType<typeof getPlayerFinalStats>>[number]
