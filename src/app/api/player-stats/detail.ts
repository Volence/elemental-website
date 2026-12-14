import { loadMapTeams } from '@/lib/scrim-analytics/map-teams'
import { loadMapScores } from '@/lib/scrim-analytics/map-scores'
import { Prisma } from '../../../../generated/prisma/client'
import { finalStats, healingRate } from '@/lib/scrim-parser/final-stats'
import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { round } from '@/lib/scrim-parser/utils'
import { batchCalculateStats } from '@/lib/scrim-parser/batch-stats'
import { playedMeaningfully } from '@/lib/scrim-parser/player-maps'
import { loadHeroPortraits, heroNameToSlug } from '@/lib/scrim-parser/heroIcons'
import { getRoleForHero, heroKeyAt } from '@/lib/scrim-parser/heroes'
import { heroKeySql } from '@/lib/scrim-parser/hero-era'

type PlayerMapRow = Awaited<ReturnType<typeof finalStats>>[number]

interface MapInfoRow {
  mapDataId: number
  map_name: string
  map_type: string
  scrim_name: string
  scrim_date: Date
  pugLobbyId: number | null
}

// ── Player Detail (by personId - merges all aliases) ────

export async function getPlayerDetailByPerson(personId: number, range: string, {
  scopeMapDataIds = null, scopedScrimIds = null,
}: { scopeMapDataIds?: number[] | null; scopedScrimIds?: number[] | null } = {}) {
  // Look up Person display name
  const personRow = await prisma.$queryRaw<[{ name: string }]>`
    SELECT name FROM people WHERE id = ${personId} LIMIT 1
  `
  const personName = personRow?.[0]?.name

  if (!personName) {
    return NextResponse.json({ error: 'Person not found' }, { status: 404 })
  }

  const playerMaps = await finalStats(Prisma.sql`ps."personId" = ${personId}
    AND (${scopedScrimIds === null} OR ps."scrimId" = ANY(${scopedScrimIds ?? []}::int[]))
    AND (${scopeMapDataIds === null} OR ps."mapDataId" = ANY(${scopeMapDataIds ?? []}::int[]))`)

  if (playerMaps.length === 0) {
    return NextResponse.json({ error: 'No map stats found' }, { status: 404 })
  }

  const aliases = [...new Set(playerMaps.map(row => row.player_name))]
  return buildPlayerDetailResponse(personName, playerMaps, aliases, range, personId)
}

// ── Player Detail (by raw name - no merge) ──────────────

export async function getPlayerDetail(playerName: string, range: string, scopedScrimIds: number[] | null = null) {
  const playerMaps = await finalStats(Prisma.sql`ps.player_name = ${playerName}
    AND (${scopedScrimIds === null} OR ps."scrimId" = ANY(${scopedScrimIds ?? []}::int[]))`)

  if (playerMaps.length === 0) {
    return NextResponse.json({ error: 'Player not found' }, { status: 404 })
  }

  return buildPlayerDetailResponse(playerName, playerMaps, [playerName], range)
}

// ── Shared detail response builder ──────────────────────

async function buildPlayerDetailResponse(
  displayName: string,
  playerMaps: PlayerMapRow[],
  aliases: string[],
  range: string,
  personId?: number,
) {
  // A sub who left immediately should not consume a spot in the range.
  playerMaps = playerMaps.filter(playedMeaningfully)
  // Get map info (map name, type, scrim name, date) for all maps in one batch query
  const allMapDataIds = [...new Set(playerMaps.map((m) => m.mapDataId))]

  const mapInfoResults = await prisma.$queryRaw<MapInfoRow[]>`
    SELECT DISTINCT ON (md.id)
      md.id as "mapDataId",
      ms.map_name,
      ms.map_type,
      s.name as scrim_name,
      s.date as scrim_date,
      s."pugLobbyId" as "pugLobbyId"
    FROM scrim_map_data md
    JOIN scrim_maps sm ON md."mapId" = sm.id
    JOIN scrim_scrims s ON sm."scrimId" = s.id
    JOIN scrim_match_starts ms ON ms."mapDataId" = md.id
    WHERE md.id = ANY(${allMapDataIds}::int[])
    ORDER BY md.id
  `

  const mapInfoMap = new Map(
    mapInfoResults.map((info) => [
      info.mapDataId,
      {
        mapName: info.map_name,
        mapType: info.map_type,
        scrimName: info.scrim_name,
        scrimDate: info.scrim_date,
        pugLobbyId: info.pugLobbyId,
      },
    ])
  )

  // ── Apply range filter ──
  // Sort mapDataIds by scrim date descending and filter
  const sortedMapIds = [...mapInfoMap.entries()]
    .sort((a, b) => new Date(b[1].scrimDate).getTime() - new Date(a[1].scrimDate).getTime() || b[0] - a[0])
    .map(([id]) => id)

  let filteredMapIds: Set<number>
  if (range === 'last20') {
    filteredMapIds = new Set(sortedMapIds.slice(0, 20))
  } else if (range === 'last50') {
    filteredMapIds = new Set(sortedMapIds.slice(0, 50))
  } else if (range === 'last30d') {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    filteredMapIds = new Set(sortedMapIds.filter(id => {
      const info = mapInfoMap.get(id)
      return info && new Date(info.scrimDate) >= cutoff
    }))
  } else {
    filteredMapIds = new Set(sortedMapIds)
  }

  // Filter playerMaps to only include maps in the range
  playerMaps = playerMaps.filter(m => filteredMapIds.has(m.mapDataId))

  // Pre-Season 5 Sombra counts as her own hero (see heroKeyAt)
  playerMaps = playerMaps.map((m) => ({ ...m, player_hero: heroKeyAt(m.player_hero, mapInfoMap.get(m.mapDataId)?.scrimDate) }))
  const mapDataIds = [...new Set(playerMaps.map((m) => m.mapDataId))]

  if (!mapDataIds.length) {
    return NextResponse.json({ error: 'No maps played in this range' }, { status: 404 })
  }

  // Calculate advanced stats for all maps in batch (4 bulk queries instead of ~10×N)
  const advancedStatsMap = await batchCalculateStats(mapDataIds, aliases)

  // Build per-map, per-hero rows
  const maps = playerMaps.map((row) => {
    const info = mapInfoMap.get(row.mapDataId)
    const advanced = advancedStatsMap.get(row.mapDataId)

    return {
      mapDataId: row.mapDataId,
      mapName: info?.mapName ?? 'Unknown',
      mapType: info?.mapType ?? 'Unknown',
      scrimName: info?.scrimName ?? 'Unknown',
      scrimDate: info?.scrimDate ?? new Date(),
      pugLobbyId: info?.pugLobbyId ?? null,
      hero: row.player_hero,
      eliminations: row.eliminations,
      finalBlows: row.final_blows,
      deaths: row.deaths,
      damage: round(row.hero_damage_dealt),
      healing: round(row.healing_dealt),
      healingMissing: row.healingMissing,
      firstPickPct: advanced?.firstPickPercentage ?? 0,
      firstDeathPct: advanced?.firstDeathPercentage ?? 0,
      fletaPct: advanced?.fletaDeadliftPercentage ?? 0,
      ultCharge: advanced?.averageUltChargeTime ?? 0,
      ultHold: advanced?.averageTimeToUseUlt ?? 0,
      kPerUlt: advanced?.killsPerUltimate ?? 0,
      drought: advanced?.droughtTime ?? 0,
    }
  })

  // Sort by date descending
  maps.sort((a, b) => new Date(b.scrimDate).getTime() - new Date(a.scrimDate).getTime() || b.mapDataId - a.mapDataId)

  // Hero pool: aggregate per hero across all maps
  type HeroAgg = {
    recovered: number; missing: number; recordedTime: number;
    maps: Set<number>; elims: number; deaths: number; damage: number; healing: number; time: number; fb: number;
    allDamage: number; barrierDamage: number; healingReceived: number; selfHealing: number;
    damageTaken: number; damageBlocked: number; defAssists: number; offAssists: number;
    ultsEarned: number; ultsUsed: number; soloKills: number; objKills: number;
    envKills: number; envDeaths: number; critHits: number; shotsHit: number;
    shotsFired: number; multikillBest: number; multikills: number; scopedHits: number; scopedShots: number;
  }
  const heroStats = new Map<string, HeroAgg>()
  for (const row of playerMaps) {
    const existing = heroStats.get(row.player_hero) ?? {
      recovered: 0, missing: 0, recordedTime: 0,
      maps: new Set(), elims: 0, deaths: 0, damage: 0, healing: 0, time: 0, fb: 0,
      allDamage: 0, barrierDamage: 0, healingReceived: 0, selfHealing: 0,
      damageTaken: 0, damageBlocked: 0, defAssists: 0, offAssists: 0,
      ultsEarned: 0, ultsUsed: 0, soloKills: 0, objKills: 0,
      envKills: 0, envDeaths: 0, critHits: 0, shotsHit: 0,
      shotsFired: 0, multikillBest: 0, multikills: 0, scopedHits: 0, scopedShots: 0,
    }
    existing.maps.add(row.mapDataId)
    existing.elims += row.eliminations
    existing.deaths += row.deaths
    existing.damage += row.hero_damage_dealt
    if (row.healingRecovered) existing.recovered++
    if (row.healingMissing) existing.missing++
    else existing.recordedTime += row.hero_time_played
    existing.healing += row.healing_dealt
    existing.time += row.hero_time_played
    existing.fb += row.final_blows
    existing.allDamage += row.all_damage_dealt
    existing.barrierDamage += row.barrier_damage_dealt
    existing.healingReceived += row.healing_received
    existing.selfHealing += row.self_healing
    existing.damageTaken += row.damage_taken
    existing.damageBlocked += row.damage_blocked
    existing.defAssists += row.defensive_assists
    existing.offAssists += row.offensive_assists
    existing.ultsEarned += row.ultimates_earned
    existing.ultsUsed += row.ultimates_used
    existing.soloKills += row.solo_kills
    existing.objKills += row.objective_kills
    existing.envKills += row.environmental_kills
    existing.envDeaths += row.environmental_deaths
    existing.critHits += row.critical_hits
    existing.shotsHit += row.shots_hit
    existing.shotsFired += row.shots_fired
    existing.multikillBest = Math.max(existing.multikillBest, row.multikill_best)
    existing.multikills += row.multikills
    existing.scopedShots += row.scoped_shots
    existing.scopedHits += row.scoped_shots_hit
    heroStats.set(row.player_hero, existing)
  }

  // Load hero portraits for avatar URLs
  const portraits = await loadHeroPortraits()

  const heroPool = [...heroStats.entries()]
    .map(([hero, s]) => {
      const mapCount = s.maps.size
      const t10 = s.time > 0 ? 600 / s.time : 0  // per-10-minute multiplier

      // Aggregate advanced stats for maps where this hero was played
      const heroMapIds = [...s.maps]
      const heroAdvanced = heroMapIds
        .map((mdId) => advancedStatsMap.get(mdId))
        .filter((a): a is NonNullable<typeof a> => a != null)
      const advCount = heroAdvanced.length

      return {
        hero,
        portrait: portraits.get(heroNameToSlug(hero)) ?? null,
        mapsPlayed: mapCount,
        totalTime: round(s.time),
        totalElims: s.elims,
        totalDeaths: s.deaths,
        totalDamage: round(s.damage),
        totalHealing: round(s.healing),
        healingMissingMaps: s.missing,
        healingRecoveredMaps: s.recovered,
        totalFB: s.fb,
        // Extended stats
        allDamageDealt: round(s.allDamage),
        barrierDamageDealt: round(s.barrierDamage),
        healingReceived: round(s.healingReceived),
        selfHealing: round(s.selfHealing),
        damageTaken: round(s.damageTaken),
        damageBlocked: round(s.damageBlocked),
        defensiveAssists: s.defAssists,
        offensiveAssists: s.offAssists,
        ultimatesEarned: s.ultsEarned,
        ultimatesUsed: s.ultsUsed,
        soloKills: s.soloKills,
        objectiveKills: s.objKills,
        environmentalKills: s.envKills,
        environmentalDeaths: s.envDeaths,
        criticalHits: s.critHits,
        criticalHitAccuracy: s.shotsHit > 0 ? round(100 * s.critHits / s.shotsHit) : 0,
        weaponAccuracy: s.shotsFired > 0 ? round(100 * s.shotsHit / s.shotsFired) : 0,
        multikillBest: s.multikillBest,
        multikills: s.multikills,
        scopedAccuracy: s.scopedShots > 0 ? round(100 * s.scopedHits / s.scopedShots) : 0,
        // Per-10-min rates
        elimsPer10: round(s.elims * t10),
        deathsPer10: round(s.deaths * t10),
        fbPer10: round(s.fb * t10),
        damagePer10: round(s.damage * t10),
        allDamagePer10: round(s.allDamage * t10),
        ultsEarnedPer10: round(s.ultsEarned * t10),
        healingPer10: s.recordedTime ? round(s.healing * 600 / s.recordedTime) : 0,
        ultsPer10: round(s.ultsUsed * t10),
        soloKillsPer10: round(s.soloKills * t10),
        // Advanced per-hero stats (averaged across maps played on this hero)
        avgFletaPct: advCount > 0 ? round(heroAdvanced.reduce((a, h) => a + (h.fletaDeadliftPercentage ?? 0), 0) / advCount) : 0,
        avgFirstPickPct: advCount > 0 ? round(heroAdvanced.reduce((a, h) => a + (h.firstPickPercentage ?? 0), 0) / advCount) : 0,
        avgFirstDeathPct: advCount > 0 ? round(heroAdvanced.reduce((a, h) => a + (h.firstDeathPercentage ?? 0), 0) / advCount) : 0,
        avgUltChargeTime: advCount > 0 ? round(heroAdvanced.reduce((a, h) => a + (h.averageUltChargeTime ?? 0), 0) / advCount) : 0,
        avgKillsPerUlt: advCount > 0 ? round(heroAdvanced.reduce((a, h) => a + (h.killsPerUltimate ?? 0), 0) / advCount) : 0,
        avgUltHoldTime: advCount > 0 ? round(heroAdvanced.reduce((a, h) => a + (h.averageTimeToUseUlt ?? 0), 0) / advCount) : 0,
        avgDroughtTime: advCount > 0 ? round(heroAdvanced.reduce((a, h) => a + (h.droughtTime ?? 0), 0) / advCount) : 0,
      }
    })
    .sort((a, b) => b.totalTime - a.totalTime)

  // Career totals
  const totalMaps = mapDataIds.length
  const totalElims = maps.reduce((a, m) => a + m.eliminations, 0)
  const totalDeaths = maps.reduce((a, m) => a + m.deaths, 0)
  const totalDamage = round(playerMaps.reduce((a, m) => a + m.hero_damage_dealt, 0))
  const totalHealing = round(playerMaps.reduce((a, m) => a + m.healing_dealt, 0))
  const totalFB = maps.reduce((a, m) => a + m.finalBlows, 0)
  // These percentages belong to the map, even if a player used multiple heroes.
  const avgFPPct = round(mapDataIds.reduce((sum, id) => sum + (advancedStatsMap.get(id)?.firstPickPercentage ?? 0), 0) / totalMaps)
  const avgFDPct = round(mapDataIds.reduce((sum, id) => sum + (advancedStatsMap.get(id)?.firstDeathPercentage ?? 0), 0) / totalMaps)

  const latestMap = maps[0].mapDataId
  const rawTeam = playerMaps.find(row => row.mapDataId === latestMap)?.player_team ?? 'Unknown'
  const latestSide = (await loadMapTeams([latestMap])).get(latestMap)?.bySide.get(rawTeam)
  const team = latestSide?.name ?? rawTeam
  const payloadTeamId = latestSide?.teamId ?? null

  // ── Trend data: per-scrim averages over time ──
  // Group maps by scrimId, compute per-10 rates per scrim
  type ScrimGroup = { scrimId: number; scrimName: string; scrimDate: Date; maps: PlayerMapRow[] }
  const scrimGroups = new Map<number, ScrimGroup>()

  // Batch lookup: mapDataId → scrimId
  const mapToScrim = await prisma.$queryRaw<Array<{ mapDataId: number; scrimId: number }>>`
    SELECT md.id as "mapDataId", sm."scrimId"
    FROM scrim_map_data md
    JOIN scrim_maps sm ON md."mapId" = sm.id
    WHERE md.id = ANY(${mapDataIds}::int[])
  `
  const mapToScrimMap = new Map(mapToScrim.map(r => [r.mapDataId, r.scrimId]))

  for (const row of playerMaps) {
    const info = mapInfoMap.get(row.mapDataId)
    if (!info) continue
    const sid = mapToScrimMap.get(row.mapDataId)
    if (!sid) continue
    if (!scrimGroups.has(sid)) {
      scrimGroups.set(sid, { scrimId: sid, scrimName: info.scrimName, scrimDate: info.scrimDate, maps: [] })
    }
    scrimGroups.get(sid)!.maps.push(row)
  }

  const trendData = [...scrimGroups.values()]
    .sort((a, b) => new Date(a.scrimDate).getTime() - new Date(b.scrimDate).getTime())
    .map(sg => {
      const totalTime = sg.maps.reduce((a, m) => a + m.hero_time_played, 0)
      const t10 = totalTime > 0 ? 600 / totalTime : 0
      return {
        scrimDate: sg.scrimDate,
        scrimName: sg.scrimName,
        mapCount: new Set(sg.maps.map(row => row.mapDataId)).size,
        elimsPer10: round(sg.maps.reduce((a, m) => a + m.eliminations, 0) * t10),
        fbPer10: round(sg.maps.reduce((a, m) => a + m.final_blows, 0) * t10),
        deathsPer10: round(sg.maps.reduce((a, m) => a + m.deaths, 0) * t10),
        damagePer10: round(sg.maps.reduce((a, m) => a + m.hero_damage_dealt, 0) * t10),
        healingPer10: healingRate(sg.maps),
        damageTakenPer10: round(sg.maps.reduce((a, m) => a + m.damage_taken, 0) * t10),
        damageBlockedPer10: round(sg.maps.reduce((a, m) => a + m.damage_blocked, 0) * t10),
        ultsEarnedPer10: round(sg.maps.reduce((a, m) => a + m.ultimates_earned, 0) * t10),
        soloKillsPer10: round(sg.maps.reduce((a, m) => a + m.solo_kills, 0) * t10),
        envKillsPer10: round(sg.maps.reduce((a, m) => a + m.environmental_kills, 0) * t10),
      }
    })

  // ── Hero matchups: killed most / died to most ──
  const [killedMost, diedToMost] = await Promise.all([
    prisma.$queryRaw<Array<{ hero: string; count: bigint }>>`
      SELECT ${heroKeySql('k', 'victim_hero')} as hero, COUNT(*) as count
      FROM scrim_kills k
      WHERE k.attacker_name = ANY(${aliases}::text[])
        AND k."mapDataId" = ANY(${mapDataIds}::int[])
        AND k.event_ability != 'Resurrect'
      GROUP BY 1
      ORDER BY count DESC
      LIMIT 10
    `,
    prisma.$queryRaw<Array<{ hero: string; count: bigint }>>`
      SELECT ${heroKeySql('k', 'attacker_hero')} as hero, COUNT(*) as count
      FROM scrim_kills k
      WHERE k.victim_name = ANY(${aliases}::text[])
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

  // ── Map winrates ──
  const mapResults = await loadMapScores(mapDataIds)
  const playerSides = new Map(playerMaps.map(row => [row.mapDataId, row.player_team]))
  // Determine win/loss per map
  const mapWinMap = new Map<string, { wins: number; losses: number; draws: number }>()
  const mapTypeWinMap = new Map<string, { wins: number; losses: number; draws: number }>()

  for (const mr of mapResults.values()) {
    if (mr.team1Score == null || mr.team2Score == null) continue
    const side = playerSides.get(mr.mapDataId)
    if (side !== mr.team1 && side !== mr.team2) continue
    const diff = side === mr.team1 ? mr.team1Score - mr.team2Score : mr.team2Score - mr.team1Score
    const result = diff > 0 ? 'win' : diff < 0 ? 'loss' : 'draw'

    for (const [target, map] of [[mapWinMap, mr.mapName], [mapTypeWinMap, mr.mapType]] as const) {
      if (!target.has(map)) target.set(map, { wins: 0, losses: 0, draws: 0 })
      const entry = target.get(map)!
      if (result === 'win') entry.wins++
      else if (result === 'loss') entry.losses++
      else entry.draws++
    }
  }

  const mapWinrates = [...mapWinMap.entries()]
    .map(([map, r]) => ({
      map,
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
      total: r.wins + r.losses + r.draws,
      winrate: (r.wins + r.losses + r.draws) > 0 ? round((r.wins / (r.wins + r.losses + r.draws)) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total)

  const mapTypeWinrates = [...mapTypeWinMap.entries()]
    .map(([mapType, r]) => ({
      mapType,
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
      total: r.wins + r.losses + r.draws,
      winrate: (r.wins + r.losses + r.draws) > 0 ? round((r.wins / (r.wins + r.losses + r.draws)) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total)

  // ── Role time split ──
  const roleTimeSplit: Record<string, number> = { Tank: 0, Damage: 0, Support: 0 }
  for (const row of playerMaps) {
    const role = getRoleForHero(row.player_hero)
    roleTimeSplit[role] = (roleTimeSplit[role] ?? 0) + row.hero_time_played
  }
  // Round values
  for (const key of Object.keys(roleTimeSplit)) {
    roleTimeSplit[key] = round(roleTimeSplit[key])
  }

  // ── Final blows by method ──
  const fbByMethod = await prisma.$queryRaw<Array<{ method: string; count: bigint }>>`
    SELECT event_ability as method, COUNT(*) as count
    FROM scrim_kills
    WHERE attacker_name = ANY(${aliases}::text[])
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

  return NextResponse.json({
    player: {
      name: displayName,
      personId: personId ?? null,
      aliases,
      team,
      payloadTeamId,
      mostPlayedHero: heroPool[0]?.hero ?? 'Unknown',
      mapsPlayed: totalMaps,
    },
    career: {
      eliminations: totalElims,
      deaths: totalDeaths,
      damage: totalDamage,
      healing: totalHealing,
      finalBlows: totalFB,
      avgFirstPickPct: avgFPPct,
      avgFirstDeathPct: avgFDPct,
    },
    heroPool,
    maps,
    trendData,
    heroMatchups,
    mapWinrates,
    mapTypeWinrates,
    roleTimeSplit,
    finalBlowsByMethod,
  })
}
