import { Prisma } from '../../../../generated/prisma/client'
import { finalStats, finalStatsSql, healingRate } from '@/lib/scrim-parser/final-stats'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { round } from '@/lib/scrim-parser/utils'
import { loadHeroPortraits, heroNameToSlug } from '@/lib/scrim-parser/heroIcons'
import { getRoleForHero, heroBaseName } from '@/lib/scrim-parser/heroes'
import { heroKeySql } from '@/lib/scrim-parser/hero-era'
import { getUserScope } from '@/access/scrimScope'

// ────────────────────────────────────────────────────────────────────────
// GET /api/scrim-hero-stats
//   → Hero list with aggregate stats
//   ?team=TeamName  - filter by team
//   ?range=all|last7d|last30d|last10|last20  - time/scrim range
//
// GET /api/scrim-hero-stats?hero=Ana
//   → Detailed stats for a single hero
// ────────────────────────────────────────────────────────────────────────

type HeroListRow = {
  player_hero: string
  total_maps: bigint
  total_elims: bigint
  total_deaths: bigint
  total_damage: number
  total_healing: number
  total_fb: bigint
  total_time: number
}

type HeroStatRow = Awaited<ReturnType<typeof finalStats>>[number]

type MapInfoRow = {
  mapDataId: number
  map_name: string
  map_type: string
  scrim_name: string
  scrim_date: Date
  scrimId: number
}

// ── Team Name Normalization ──
// Maps raw scrim team names (e.g. "Vicious Inferno") to Payload team names (e.g. "Inferno")
// using scrim_scrims.payloadTeamId → teams.name

type TeamInfo = {
  rawName: string
  displayName: string
  payloadTeamId: number | null
  isOurTeam: boolean
}

async function buildTeamMapping(ids: number[] | null): Promise<TeamInfo[]> {
  const allowed = ids ? Prisma.sql`AND ps."scrimId" = ANY(${ids}::int[])` : Prisma.empty
  // 1. Get all distinct raw team names
  const rawTeamRows = await prisma.$queryRaw<Array<{ player_team: string }>>`
    SELECT DISTINCT player_team FROM scrim_player_stats ps
    WHERE hero_time_played > 0 AND player_team IS NOT NULL AND player_team != ''
      ${allowed}
    ORDER BY player_team
  `

  // 2. Map raw team names → Payload team names using scrim_scrims.payloadTeamId
  const rawToPayload = new Map<string, { teamId: number; teamName: string }>()
  try {
    const scrimTeams = await prisma.$queryRaw<Array<{ raw_team: string; team_id: number; team_name: string }>>`
      SELECT DISTINCT
        ps.player_team as raw_team,
        t.id as team_id,
        t.name as team_name
      FROM scrim_player_stats ps
      JOIN scrim_scrims s ON s.id = ps."scrimId"
      JOIN teams t ON s."payloadTeamId" = t.id OR s."payloadTeamId2" = t.id
      WHERE (s."payloadTeamId" IS NOT NULL OR s."payloadTeamId2" IS NOT NULL)
        AND ps.player_team IS NOT NULL
        AND ps.player_team != ''
        ${allowed}
    `
    for (const row of scrimTeams) {
      // Map raw team name if it contains the Payload team name (case-insensitive)
      // Prefer a specific name like ELMT Inferno over the shared ELMT prefix.
      const raw = row.raw_team.trim().toLowerCase()
      const name = row.team_name.trim().toLowerCase()
      if (raw === name || (name !== 'elmt' && raw.includes(name) &&
          (rawToPayload.get(row.raw_team)?.teamName.length ?? 0) < name.length)) {
        rawToPayload.set(row.raw_team, { teamId: row.team_id, teamName: row.team_name })
      }
    }
  } catch { /* skip if query fails */ }

  // 3. Build categorized team list
  return rawTeamRows.map(r => {
    const payloadInfo = rawToPayload.get(r.player_team)
    const displayName = payloadInfo?.teamName ?? r.player_team
    const isOurTeam = !!payloadInfo
    return {
      rawName: r.player_team,
      displayName,
      payloadTeamId: payloadInfo?.teamId ?? null,
      isOurTeam,
    }
  })
}

/** Get scrim IDs that belong to the given Payload team IDs (parameterized) */
async function getScrimIdsForTeams(teamIds: number[]): Promise<number[]> {
  if (teamIds.length === 0) return []
  const rows = await prisma.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM scrim_scrims
    WHERE "payloadTeamId" = ANY(${teamIds}::int[])
       OR "payloadTeamId2" = ANY(${teamIds}::int[])
  `
  return rows.map(r => r.id)
}

export async function GET(req: NextRequest) {
  try {
    const hero = req.nextUrl.searchParams.get('hero')
    const range = req.nextUrl.searchParams.get('range') ?? 'all'
    const team = req.nextUrl.searchParams.get('team') ?? 'all'

    // Get user scope for data filtering
    const scope = await getUserScope()
    if (!scope) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    // Pre-compute scoped scrim IDs (parameterized)
    let scopedScrimIds: number[] | null = null
    if (!scope.isFullAccess) {
      const teamScrimIds =
        scope.teamIds.length > 0 ? await getScrimIdsForTeams(scope.teamIds) : []
      // Flagged coaches also see the external-team scrims they uploaded
      const externalIds = scope.canUploadExternalScrims
        ? (
            await prisma.$queryRaw<Array<{ id: number }>>`
              SELECT id FROM scrim_scrims
              WHERE "externalTeamName" IS NOT NULL AND "creatorEmail" = ${scope.ownerKey}
            `
          ).map((r) => r.id)
        : []
      scopedScrimIds = [...new Set([...teamScrimIds, ...externalIds])]
    }

    const allTeams = await buildTeamMapping(scopedScrimIds)
    const teams = scope.isFullAccess ? allTeams
      : allTeams.filter(t => t.payloadTeamId !== null && scope.teamIds.includes(t.payloadTeamId))
    const names = team === 'all' ? null
      : teams.filter(t => t.displayName === team || t.rawName === team).map(t => t.rawName)
    const filter = heroFilter(range, scopedScrimIds, names)
    return hero
      ? await getHeroDetail(hero, filter, teams, names)
      : await getHeroList(filter, teams)
  } catch (err) {
    console.error('[scrim-hero-stats] Error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// ── Hero List ────────────────────────────────────────────

// Choose recent scrims before filtering by hero. A hero absent in the last ten
// scrims must not silently reach back to ten older appearances on the detail page.
function heroFilter(range: string, ids: number[] | null, names: string[] | null): Prisma.Sql {
  const scrims = [Prisma.sql`TRUE`]
  if (ids) scrims.push(Prisma.sql`s.id = ANY(${ids}::int[])`)
  if (range === 'last7d' || range === 'last30d') {
    const days = range === 'last7d' ? 7 : 30
    scrims.push(Prisma.sql`s.date >= ${new Date(Date.now() - days * 86400000)}`)
  }
  const recent = range === 'last10' || range === 'last20'
  if (recent && names) {
    scrims.push(Prisma.sql`EXISTS (
      SELECT 1 FROM scrim_player_stats side
      WHERE side."scrimId" = s.id AND side.player_team = ANY(${names}::text[])
    )`)
  }
  const limit = recent ? Prisma.sql`ORDER BY s.date DESC, s.id DESC LIMIT ${range === 'last10' ? 10 : 20}` : Prisma.empty
  // A map contains both teams. Restrict the individual rows as well as the scrims.
  const side = names ? Prisma.sql`AND ps.player_team = ANY(${names}::text[])` : Prisma.empty
  return Prisma.sql`ps."scrimId" IN (
    SELECT s.id FROM scrim_scrims s WHERE ${Prisma.join(scrims, ' AND ')} ${limit}
  ) ${side}`
}

async function getHeroList(filter: Prisma.Sql, teams: TeamInfo[]) {
  const rows = await prisma.$queryRaw<HeroListRow[]>`
      SELECT
        ${heroKeySql('ps', 'player_hero')} as player_hero,
        COUNT(DISTINCT ps."mapDataId") as total_maps,
        SUM(ps.eliminations) as total_elims,
        SUM(ps.deaths) as total_deaths,
        SUM(ps.hero_damage_dealt) as total_damage,
        SUM(ps.credited_healing) as total_healing,
        SUM(ps.final_blows) as total_fb,
        SUM(ps.hero_time_played) as total_time
      FROM (${finalStatsSql(filter)}) ps
      WHERE ps.hero_time_played > 0
      GROUP BY 1
      ORDER BY total_maps DESC, total_time DESC
    `

  const portraits = await loadHeroPortraits()

  const heroes = rows.map((r) => ({
    hero: r.player_hero,
    portrait: portraits.get(heroNameToSlug(r.player_hero)) ?? null,
    role: getRoleForHero(r.player_hero),
    mapsPlayed: Number(r.total_maps),
    totalElims: Number(r.total_elims),
    totalDeaths: Number(r.total_deaths),
    totalDamage: round(r.total_damage),
    totalHealing: round(r.total_healing),
    totalFB: Number(r.total_fb),
    totalTime: round(r.total_time),
  }))

  return NextResponse.json({ heroes, teams })
}

// ── Hero Detail ──────────────────────────────────────────

async function getHeroDetail(hero: string, filter: Prisma.Sql, teams: TeamInfo[], names: string[] | null) {
  const gameHero = heroBaseName(hero)
  const rows = await finalStats(Prisma.sql`${filter} AND ps.player_hero = ${gameHero}
    AND ${heroKeySql('ps', 'player_hero')} = ${hero}`)
  const filteredStats = rows.filter(row => row.hero_time_played > 0)
  if (filteredStats.length === 0) {
    return NextResponse.json({ error: 'No data for this hero with the selected filters', teams }, { status: 404 })
  }

  const mapDataIds = [...new Set(filteredStats.map(s => s.mapDataId))]
  const mapInfoResults = await prisma.$queryRaw<MapInfoRow[]>`
    SELECT
      md.id as "mapDataId",
      ms.map_name, ms.map_type,
      s.name as scrim_name,
      s.date as scrim_date,
      s.id as "scrimId"
    FROM scrim_map_data md
    JOIN scrim_maps sm ON md."mapId" = sm.id
    JOIN scrim_scrims s ON sm."scrimId" = s.id
    JOIN scrim_match_starts ms ON ms."mapDataId" = md.id
    WHERE md.id = ANY(${mapDataIds}::int[])
    GROUP BY md.id, ms.map_name, ms.map_type, s.name, s.date, s.id
  `

  const mapInfoMap = new Map(
    mapInfoResults.map((info) => [
      info.mapDataId,
      {
        mapName: info.map_name,
        mapType: info.map_type,
        scrimName: info.scrim_name,
        scrimDate: info.scrim_date,
        scrimId: info.scrimId,
      },
    ])
  )

  // ── Career totals ──
  const totalTime = filteredStats.reduce((a, s) => a + s.hero_time_played, 0)
  const t10 = totalTime > 0 ? 600 / totalTime : 0
  const totalElims = filteredStats.reduce((a, s) => a + s.eliminations, 0)
  const totalDeaths = filteredStats.reduce((a, s) => a + s.deaths, 0)
  const totalDamage = filteredStats.reduce((a, s) => a + s.hero_damage_dealt, 0)
  const totalHealing = filteredStats.reduce((a, s) => a + s.healing_dealt, 0)
  const totalFB = filteredStats.reduce((a, s) => a + s.final_blows, 0)

  // Precision + ult economy. Accuracy is re-derived from raw shot counts (not
  // averaged from the per-snapshot percentage) so maps weight by volume.
  const totalShotsFired = filteredStats.reduce((a, s) => a + s.shots_fired, 0)
  const totalShotsHit = filteredStats.reduce((a, s) => a + s.shots_hit, 0)
  const totalCrits = filteredStats.reduce((a, s) => a + s.critical_hits, 0)
  const totalUltsEarned = filteredStats.reduce((a, s) => a + s.ultimates_earned, 0)
  const totalUltsUsed = filteredStats.reduce((a, s) => a + s.ultimates_used, 0)

  // ── Top players on this hero ──
  const playerAgg = new Map<string, { maps: Set<number>; elims: number; deaths: number; damage: number; healing: number; recordedTime: number; missing: number; time: number; fb: number }>()
  for (const s of filteredStats) {
    const existing = playerAgg.get(s.player_name) ?? { maps: new Set(), elims: 0, deaths: 0, damage: 0, healing: 0, recordedTime: 0, missing: 0, time: 0, fb: 0 }
    existing.maps.add(s.mapDataId)
    existing.elims += s.eliminations
    existing.deaths += s.deaths
    existing.damage += s.hero_damage_dealt
    if (s.healingMissing) existing.missing++
    else existing.recordedTime += s.hero_time_played
    existing.healing += s.healing_dealt
    existing.time += s.hero_time_played
    existing.fb += s.final_blows
    playerAgg.set(s.player_name, existing)
  }

  const topPlayers = [...playerAgg.entries()]
    .map(([name, s]) => {
      const pt10 = s.time > 0 ? 600 / s.time : 0
      return {
        name,
        mapsPlayed: s.maps.size,
        totalTime: round(s.time),
        elimsPer10: round(s.elims * pt10),
        deathsPer10: round(s.deaths * pt10),
        damagePer10: round(s.damage * pt10),
        healingPer10: s.recordedTime ? round(s.healing * 600 / s.recordedTime) : 0,
        healingUnavailable: s.missing > 0 && !s.healing,
        fbPer10: round(s.fb * pt10),
      }
    })
    .sort((a, b) => b.mapsPlayed - a.mapsPlayed)

  // ── Best performance (highest FB game) ──
  let bestGame = null
  if (filteredStats.length > 0) {
    const best = filteredStats.reduce((a, b) => a.final_blows > b.final_blows ? a : b)
    const info = mapInfoMap.get(best.mapDataId)
    bestGame = {
      player: best.player_name,
      mapDataId: best.mapDataId,
      mapName: info?.mapName ?? 'Unknown',
      scrimName: info?.scrimName ?? 'Unknown',
      scrimDate: info?.scrimDate ?? new Date(),
      finalBlows: best.final_blows,
      eliminations: best.eliminations,
      deaths: best.deaths,
      damage: round(best.hero_damage_dealt),
      healing: round(best.healing_dealt),
    }
  }

  // ── Trend data: per-scrim averages ──
  const scrimGroups = new Map<number, { scrimId: number; scrimName: string; scrimDate: Date; stats: HeroStatRow[] }>()
  for (const s of filteredStats) {
    const info = mapInfoMap.get(s.mapDataId)
    if (!info) continue
    if (!scrimGroups.has(info.scrimId)) {
      scrimGroups.set(info.scrimId, { scrimId: info.scrimId, scrimName: info.scrimName, scrimDate: info.scrimDate, stats: [] })
    }
    scrimGroups.get(info.scrimId)!.stats.push(s)
  }

  const trendData = [...scrimGroups.values()]
    .sort((a, b) => new Date(a.scrimDate).getTime() - new Date(b.scrimDate).getTime())
    .map(sg => {
      const time = sg.stats.reduce((a, s) => a + s.hero_time_played, 0)
      const st10 = time > 0 ? 600 / time : 0
      return {
        scrimDate: sg.scrimDate,
        scrimName: sg.scrimName,
        mapCount: new Set(sg.stats.map(row => row.mapDataId)).size,
        elimsPer10: round(sg.stats.reduce((a, s) => a + s.eliminations, 0) * st10),
        fbPer10: round(sg.stats.reduce((a, s) => a + s.final_blows, 0) * st10),
        deathsPer10: round(sg.stats.reduce((a, s) => a + s.deaths, 0) * st10),
        damagePer10: round(sg.stats.reduce((a, s) => a + s.hero_damage_dealt, 0) * st10),
        healingPer10: healingRate(sg.stats),
      }
    })

  // ── Hero matchups ──
  const attacking = names ? Prisma.sql`AND attacker_team = ANY(${names}::text[])` : Prisma.empty
  const defending = names ? Prisma.sql`AND victim_team = ANY(${names}::text[])` : Prisma.empty
  const [killedMost, diedToMost] = await Promise.all([
    prisma.$queryRaw<Array<{ hero: string; count: bigint }>>`
      SELECT ${heroKeySql('k', 'victim_hero')} as hero, COUNT(*) as count
      FROM scrim_kills k
      WHERE k.attacker_hero = ${gameHero} ${attacking}
        AND k."mapDataId" = ANY(${mapDataIds}::int[])
        AND k.event_ability != 'Resurrect'
      GROUP BY 1
      ORDER BY count DESC
      LIMIT 10
    `,
    prisma.$queryRaw<Array<{ hero: string; count: bigint }>>`
      SELECT ${heroKeySql('k', 'attacker_hero')} as hero, COUNT(*) as count
      FROM scrim_kills k
      WHERE k.victim_hero = ${gameHero} ${defending}
        AND k."mapDataId" = ANY(${mapDataIds}::int[])
        AND k.event_ability != 'Resurrect'
      GROUP BY 1
      ORDER BY count DESC
      LIMIT 10
    `,
  ])

  const heroMatchups = {
    killedMost: killedMost.map(r => ({ hero: r.hero, count: Number(r.count) })),
    diedToMost: diedToMost.map(r => ({ hero: r.hero, count: Number(r.count) })),
  }

  // ── Final blows by method ──
  const fbByMethod = await prisma.$queryRaw<Array<{ method: string; count: bigint }>>`
    SELECT event_ability as method, COUNT(*) as count
    FROM scrim_kills
    WHERE attacker_hero = ${gameHero} ${attacking}
      AND "mapDataId" = ANY(${mapDataIds}::int[])
      AND event_ability != 'Resurrect'
      AND event_ability != '0'
      AND event_ability != ''
    GROUP BY event_ability
    ORDER BY count DESC
  `

  const finalBlowsByMethod = fbByMethod.map(r => ({
    method: r.method,
    count: Number(r.count),
  }))

  // Portrait
  const portraits = await loadHeroPortraits()

  return NextResponse.json({
    teams,
    hero: {
      name: hero,
      portrait: portraits.get(heroNameToSlug(hero)) ?? null,
      role: getRoleForHero(hero),
      mapsPlayed: mapDataIds.length,
      totalTime: round(totalTime),
    },
    career: {
      eliminations: totalElims,
      deaths: totalDeaths,
      damage: round(totalDamage),
      healing: round(totalHealing),
      finalBlows: totalFB,
      elimsPer10: round(totalElims * t10),
      deathsPer10: round(totalDeaths * t10),
      damagePer10: round(totalDamage * t10),
      healingPer10: healingRate(filteredStats),
      partialHealing: filteredStats.some(row => row.healingMissing),
      fbPer10: round(totalFB * t10),
      shotsFired: totalShotsFired,
      shotsHit: totalShotsHit,
      crits: totalCrits,
      weaponAccuracy: totalShotsFired > 0 ? round((totalShotsHit / totalShotsFired) * 100) : 0,
      critAccuracy: totalShotsHit > 0 ? round((totalCrits / totalShotsHit) * 100) : 0,
      ultsEarned: totalUltsEarned,
      ultsUsed: totalUltsUsed,
      ultsPer10: round(totalUltsEarned * t10),
      ultEfficiency: totalUltsEarned > 0 ? round((totalUltsUsed / totalUltsEarned) * 100) : 0,
    },
    topPlayers,
    bestGame,
    trendData,
    heroMatchups,
    finalBlowsByMethod,
  })
}
