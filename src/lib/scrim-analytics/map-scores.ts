import prisma from '@/lib/prisma'

type Score = { team1Score: number | null; team2Score: number | null }
type ScoreInputs = Score & {
  override: string | null
  mapType: string
  roundScore1: number | null
  roundScore2: number | null
  distance1: number | null
  distance2: number | null
}

/** Always resolve in raw log order. Only the caller knows which side is being viewed. */
export function resolveScore(input: ScoreInputs): Score & { estimated: boolean } {
  const corrected = input.override?.trim().match(/^(\d+)\s*-\s*(\d+)$/)
  if (corrected) return { team1Score: Number(corrected[1]), team2Score: Number(corrected[2]), estimated: false }
  const { team1Score, team2Score, distance1, distance2 } = input
  if (team1Score != null && team2Score != null) return { team1Score, team2Score, estimated: false }

  if (input.mapType === 'Escort' && (distance1 != null || distance2 != null)) {
    const diff = (distance1 ?? 0) - (distance2 ?? 0)
    return { team1Score: Number(diff > 0), team2Score: Number(diff < 0), estimated: true }
  }
  return {
    team1Score: input.roundScore1,
    team2Score: input.roundScore2,
    estimated: input.roundScore1 != null && input.roundScore2 != null,
  }
}

type MapRow = ScoreInputs & {
  mapDataId: number
  team1: string
  team2: string
  mapName: string
  matchTime: number | null
}

/** Duplicate end events are possible. Fetch a single, deterministic result per map. */
export async function loadMapScores(ids: number[]) {
  const results = new Map<number, MapRow & { estimated: boolean }>()
  if (!ids.length) return results
  const rows = await prisma.$queryRaw<MapRow[]>`
    SELECT DISTINCT ON (md.id) md.id AS "mapDataId", md.score_override AS override,
      ms.team_1_name AS team1, ms.team_2_name AS team2, ms.map_name AS "mapName", ms.map_type AS "mapType",
      me.team_1_score AS "team1Score", me.team_2_score AS "team2Score",
      re.team_1_score AS "roundScore1", re.team_2_score AS "roundScore2",
      COALESCE(me.match_time, re.match_time) AS "matchTime", pp.distance1, pp.distance2
    FROM scrim_map_data md
    JOIN scrim_match_starts ms ON ms."mapDataId" = md.id
    LEFT JOIN LATERAL (
      SELECT team_1_score, team_2_score, match_time FROM scrim_match_ends
      WHERE "mapDataId" = md.id ORDER BY round_number DESC, match_time DESC, id DESC LIMIT 1
    ) me ON true
    LEFT JOIN LATERAL (
      SELECT team_1_score, team_2_score, match_time FROM scrim_round_ends
      WHERE "mapDataId" = md.id ORDER BY round_number DESC, match_time DESC, id DESC LIMIT 1
    ) re ON true
    LEFT JOIN LATERAL (
      SELECT MAX(payload_capture_progress) FILTER (WHERE round_number = 1) AS distance1,
             MAX(payload_capture_progress) FILTER (WHERE round_number = 2) AS distance2
      FROM scrim_payload_progress
      WHERE "mapDataId" = md.id AND ms.map_type = 'Escort' AND me.team_1_score IS NULL
    ) pp ON true
    WHERE md.id = ANY(${ids}::int[])
    ORDER BY md.id, ms.id
  `
  for (const row of rows) results.set(row.mapDataId, { ...row, ...resolveScore(row) })
  return results
}
