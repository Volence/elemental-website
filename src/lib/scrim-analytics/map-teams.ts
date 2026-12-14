import prisma from '@/lib/prisma'
import { buildSideLookup, resolveOurSide, type RosterSideRow } from './our-side'

type MapInfo = {
  mapDataId: number
  rawTeam1: string
  rawTeam2: string
  primary: number | null
  secondary: number | null
  primaryName: string | null
  secondaryName: string | null
  uploaderSideRaw: string | null
}
type Side = { name: string; teamId: number | null }

export function resolveMapTeams(map: MapInfo, sides: Map<string, string>) {
  const { rawTeam1, rawTeam2, primary, secondary, primaryName, secondaryName } = map
  const bySide = new Map<string, Side>()
  let ours = primary == null ? map.uploaderSideRaw : resolveOurSide({
    mapDataId: map.mapDataId, rawTeam1, rawTeam2, sides,
    viewTeamId: primary, otherTeamId: secondary, uploaderTeamId: primary,
    uploaderSideRaw: map.uploaderSideRaw,
  })
  // A literal name can identify a side in old uploads without a roster or side selection.
  // Never use substring matches: "ELMT Inferno" is not the flagship "ELMT".
  if (!ours && primaryName) {
    const exact = [rawTeam1, rawTeam2].filter(raw =>
      [primaryName, 'ELMT ' + primaryName].some(name => name.toLowerCase() === raw.toLowerCase()))
    if (exact.length === 1) ours = exact[0]
  }
  if (ours && rawTeam1 !== rawTeam2 && (ours === rawTeam1 || ours === rawTeam2)) {
    const other = ours === rawTeam1 ? rawTeam2 : rawTeam1
    bySide.set(ours, { name: primaryName || ours, teamId: primary })
    bySide.set(other, { name: secondaryName || other, teamId: secondary })
  }
  return { primary, secondary, bySide }
}

/** Raw side labels are local to a map. Limit both queries to the maps being displayed. */
export async function loadMapTeams(ids: number[]) {
  const result = new Map<number, ReturnType<typeof resolveMapTeams>>()
  const mapIds = [...new Set(ids)]
  if (!mapIds.length) return result
  const [maps, votes] = await Promise.all([
    prisma.$queryRaw<MapInfo[]>`
      SELECT DISTINCT ON (md.id) md.id AS "mapDataId",
        COALESCE(ms.team_1_name, 'Team 1') AS "rawTeam1", COALESCE(ms.team_2_name, 'Team 2') AS "rawTeam2",
        s."payloadTeamId" AS "primary", s."payloadTeamId2" AS "secondary", s."ourSideRaw" AS "uploaderSideRaw",
        COALESCE(t1.name, s."externalTeamName") AS "primaryName", COALESCE(t2.name, s."opponentName") AS "secondaryName"
      FROM scrim_map_data md
      JOIN scrim_scrims s ON md."scrimId" = s.id
      JOIN scrim_match_starts ms ON ms."mapDataId" = md.id
      LEFT JOIN teams t1 ON t1.id = s."payloadTeamId"
      LEFT JOIN teams t2 ON t2.id = s."payloadTeamId2"
      WHERE md.id = ANY(${mapIds}::int[])
      ORDER BY md.id, ms.id
    `,
    prisma.$queryRaw<RosterSideRow[]>`
      SELECT ps."mapDataId", tr."_parent_id" AS "teamId", ps.player_team AS side,
        COUNT(DISTINCT ps."personId")::int AS players
      FROM scrim_player_stats ps
      JOIN scrim_scrims s ON s.id = ps."scrimId"
      JOIN teams_roster tr ON tr.person_id = ps."personId"
        AND tr."_parent_id" IN (s."payloadTeamId", s."payloadTeamId2")
      WHERE ps."mapDataId" = ANY(${mapIds}::int[])
      GROUP BY ps."mapDataId", tr."_parent_id", ps.player_team
    `,
  ])
  const sides = buildSideLookup(votes)
  for (const map of maps) result.set(map.mapDataId, resolveMapTeams(map, sides))
  return result
}
