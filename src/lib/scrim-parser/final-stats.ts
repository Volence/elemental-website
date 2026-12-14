import prisma from '@/lib/prisma'
import { round } from './utils'
import { Prisma, type ScrimPlayerStat } from '../../../generated/prisma/client'
import { heroKeySql } from './hero-era'
import { heroRoleMapping } from './heroes'

const supports = Object.keys(heroRoleMapping).filter(hero => heroRoleMapping[hero] === 'Support')

/**
 * Workshop emits cumulative snapshots, including at intermediate round boundaries.
 * Prefer the latest per hero. Some builds report zero healing on a support even when
 * the same log recorded healing events or a cumulative scoreboard in position samples.
 * Resolve on read so previously uploaded maps benefit too. Never add sources together.
 * The caller supplies its scope against alias ps, before any fallback lookups.
 */
export function finalStatsSql(filter: Prisma.Sql) {
  return Prisma.sql`
    WITH snapshots AS (
      SELECT DISTINCT ON (ps."mapDataId", ps.player_team, ps.player_name, ps.player_hero)
        ps.*, MAX(ps.healing_dealt) OVER (
          PARTITION BY ps."mapDataId", ps.player_team, ps.player_name, ps.player_hero
        ) AS peak_healing
      FROM scrim_player_stats ps
      WHERE ps."mapDataId" IS NOT NULL AND (${filter})
      ORDER BY ps."mapDataId", ps.player_team, ps.player_name, ps.player_hero, ps.match_time DESC, ps.id DESC
    ), missing AS MATERIALIZED (
      SELECT f.id, f."mapDataId", f.player_name, f.player_team, f.player_hero, f.peak_healing
      FROM snapshots f
      WHERE f.healing_dealt = 0 AND ${heroKeySql('f', 'player_hero')} = ANY(${supports}::text[])
    ), recovered AS MATERIALIZED (
      -- Look up events only for the few missing support summaries. Doing this
      -- inside the outer SELECT made the planner budget a scan per stat row.
      SELECT f.id, GREATEST(f.peak_healing, COALESCE(
        (SELECT SUM(e.event_healing) FROM scrim_healing_events e
          WHERE e."mapDataId" = f."mapDataId" AND e.healer_name = f.player_name
            AND e.healer_team = f.player_team AND e.healer_hero = f.player_hero
            AND lower(e.is_health_pack) NOT IN ('true', '1') AND e.event_healing > 0),
        -- Position counters are player-wide. Credit only increases observed on the same
        -- hero, never a previous hero's balance or a jump across a swap.
        (SELECT NULLIF(SUM(GREATEST(0, ticks.healing_dealt - ticks.previous)), 0)
         FROM (
           SELECT p.player_hero, p.healing_dealt,
             LAG(p.healing_dealt, 1, 0) OVER timeline AS previous,
             LAG(p.player_hero, 1, p.player_hero) OVER timeline AS previous_hero
           FROM scrim_player_positions p
           WHERE p."mapDataId" = f."mapDataId" AND p.player_name = f.player_name
             AND p.player_team = f.player_team AND p.healing_dealt IS NOT NULL
           WINDOW timeline AS (ORDER BY p.match_time, p.id)
         ) ticks WHERE ticks.player_hero = f.player_hero AND ticks.previous_hero = f.player_hero),
        0
      )) AS amount
      FROM missing f
    )
    SELECT f.*, COALESCE(r.amount, f.healing_dealt) AS credited_healing,
      -- If event logging was enabled, an observed zero is still a valid stat.
      CASE WHEN r.amount = 0 AND f.hero_time_played >= 60
        THEN NOT EXISTS (SELECT 1 FROM scrim_healing_events e WHERE e."mapDataId" = f."mapDataId")
          AND NOT EXISTS (SELECT 1 FROM scrim_player_positions p WHERE p."mapDataId" = f."mapDataId"
            AND p.player_team = f.player_team AND p.player_name = f.player_name
            AND p.player_hero = f.player_hero AND p.healing_dealt IS NOT NULL)
        ELSE FALSE END AS unverified_zero
    FROM snapshots f LEFT JOIN recovered r ON r.id = f.id
  `
}

// The SQL filter excludes orphaned rows and returns one snapshot per hero.
export async function finalStats(filter: Prisma.Sql) {
  type Row = ScrimPlayerStat & { mapDataId: number; credited_healing: number; peak_healing: number; unverified_zero: boolean }
  const rows = await prisma.$queryRaw<Row[]>`${finalStatsSql(filter)}`
  return rows.map(({ credited_healing, peak_healing, unverified_zero, ...row }) => ({
    ...row,
    healing_dealt: credited_healing,
    healingMissing: unverified_zero && credited_healing === 0,
    healingRecovered: row.healing_dealt === 0 && credited_healing > 0,
  }))
}

export function healingRate(rows: Array<{ healing_dealt: number; hero_time_played: number; healingMissing: boolean }>) {
  const seconds = rows.reduce((sum, row) => sum + (row.healingMissing ? 0 : row.hero_time_played), 0)
  const healing = rows.reduce((sum, row) => sum + row.healing_dealt, 0)
  return seconds ? round(healing * 600 / seconds) : 0
}
