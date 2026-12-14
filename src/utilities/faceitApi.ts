/** Shared FACEIT reads for live sync, casting sheets and season archives. */
const leagues = 'https://www.faceit.com/api/team-leagues/v2'
const championships = 'https://www.faceit.com/api/championships/v1'
const dataApi = 'https://open.faceit.com/data/v4'

export interface Standing {
  premade_team_id: string
  name: string
  rank_start: number
  rank_end?: number
  points: number
  won: number
  lost: number
  tied?: number
  matches: number
}

export interface FaceitMatch {
  factions: Array<{ id: string; number: number }>
  status: string
  winner?: string
  origin?: {
    id: string
    state?: string
    schedule?: number
    startedAt?: number
    finishedAt?: number
  }
}

export function matchTime(value?: number | string): string | null {
  const n = Number(value)
  const date = new Date(n < 1e12 ? n * 1000 : n)
  return date.getUTCFullYear() > 2000 && date.getUTCFullYear() < 2100 ? date.toISOString() : null
}

async function read(url: string, label: string, timeout = 15_000, key?: string) {
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeout),
    ...(key ? { headers: { Authorization: `Bearer ${key}` } } : {}),
  })
  if (!response.ok) throw new Error(`FACEIT ${label} returned HTTP ${response.status}`)
  return response.json()
}

async function pages<T>(
  url: string,
  field: 'standings' | 'items',
  size: number,
  id: (item: T) => string | undefined,
  timeout?: number,
) {
  const rows: T[] = []
  const seen = new Set<string>()
  let offset = 0
  for (let page = 0; page < 100; page++) {
    const { payload } = await read(
      `${url}&offset=${offset}&limit=${size}`,
      field === 'items' ? 'matches' : field,
      timeout,
    )
    const items: T[] = payload?.[field]
    if (!Array.isArray(items)) throw new Error(`Invalid FACEIT ${field} response`)
    const before = rows.length
    for (const item of items) {
      const key = id(item)
      if (key && seen.has(key)) continue
      if (key) seen.add(key)
      rows.push(item)
    }
    if (items.length && before === rows.length) throw new Error(`Repeated FACEIT ${field} page`)
    offset += items.length
    const total = payload.total ?? payload.totalCount ?? payload.total_count
    if (!items.length && Number(total) > offset)
      throw new Error(`Incomplete FACEIT ${field} response`)
    if (!items.length || (Number.isFinite(total) ? offset >= total : items.length < size))
      return rows
  }
  throw new Error(`FACEIT ${field} page limit reached`)
}

export function fetchStageStandings(stageId: string, timeout?: number) {
  return pages<Standing>(
    `${leagues}/standings?entityId=${encodeURIComponent(stageId)}&entityType=stage&userId=`,
    'standings',
    100,
    (s) => s.premade_team_id,
    timeout,
  )
}

export function fetchChampionshipMatches(teamId: string, championshipId: string) {
  const params = new URLSearchParams({
    participantId: teamId,
    participantType: 'TEAM',
    championshipId,
    sort: 'ASC',
  })
  return pages<FaceitMatch>(`${championships}/matches?${params}`, 'items', 70, (m) => m.origin?.id)
}

export async function fetchSeasonTree(seasonId: string) {
  const data = await read(
    `${leagues}/seasons/tree?entityType=season&entityId=${encodeURIComponent(seasonId)}`,
    'season tree',
  )
  if (!Array.isArray(data?.payload?.regions)) throw new Error('Invalid FACEIT season tree')
  return data.payload
}

// Optional detail lookups can fail without invalidating the public match feed.
export async function fetchOpponentName(id: string): Promise<string | undefined> {
  const key = process.env.FACEIT_API_KEY
  if (!key) return
  try {
    const data = await read(
      `${dataApi}/teams/${encodeURIComponent(id)}`,
      'team profile',
      15_000,
      key,
    )
    return (data?.name || data?.nickname)?.trim() || undefined
  } catch {
    return undefined
  }
}

export async function fetchMapScore(game: FaceitMatch, teamId: string) {
  const key = process.env.FACEIT_API_KEY
  if (!key || !game.origin?.id) return
  try {
    const data = await read(
      `${dataApi}/matches/${encodeURIComponent(game.origin.id)}`,
      'map scores',
      15_000,
      key,
    )
    const score = data?.results?.score
    if (![score?.faction1, score?.faction2].every((n) => Number.isSafeInteger(n) && n >= 0)) return
    const side =
      data.teams?.faction1?.team_id === teamId
        ? 1
        : data.teams?.faction2?.team_id === teamId
          ? 2
          : game.factions.find((f) => f.id === teamId)?.number
    if (side !== 1 && side !== 2) return
    const elmtScore = side === 1 ? score.faction1 : score.faction2
    const opponentScore = side === 1 ? score.faction2 : score.faction1
    if (elmtScore + opponentScore === 0) return
    if (game.winner === teamId && elmtScore <= opponentScore) return
    if (
      game.factions.some((f) => f.id !== teamId && f.id === game.winner) &&
      opponentScore <= elmtScore
    )
      return
    return { elmtScore, opponentScore }
  } catch {
    return undefined
  }
}
