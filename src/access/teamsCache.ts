import type { Payload } from 'payload'
import type { AccessTeamInput } from './resolve'

// Collection access is memoized on the request by resolveAccessForReq. A team
// update may run in a different worker, so never authorize the next request
// from a completed lookup. Only coalesce concurrent reads of the same source.
let inflight: { payload: Payload; result: Promise<AccessTeamInput[]> } | null = null
let lastKnown: AccessTeamInput[] = []

async function fetchTeams(payload: Payload): Promise<AccessTeamInput[]> {
  const res = await payload.find({
    collection: 'teams',
    limit: 0,
    depth: 0,
    overrideAccess: true,
    select: { name: true, region: true, manager: true, coaches: true, captain: true },
  })
  return res.docs.map((team) => ({
    id: Number(team.id),
    name: team.name,
    region: team.region ?? null,
    manager: team.manager ?? [],
    coaches: team.coaches ?? [],
    captain: team.captain ?? [],
  }))
}

export async function getTeamsForAccess(payload: Payload): Promise<AccessTeamInput[]> {
  if (inflight?.payload === payload) return inflight.result
  const lookup = { payload, result: fetchTeams(payload) }
  inflight = lookup
  try {
    const teams = await lookup.result
    if (inflight === lookup) lastKnown = teams
    return teams
  } finally {
    if (inflight === lookup) inflight = null
  }
}

/** Synchronous display hints only. Permission checks must await getTeamsForAccess. */
export function peekTeams(): AccessTeamInput[] {
  return lastKnown
}

export function invalidateTeamsCache(): void {
  inflight = null
}
