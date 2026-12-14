import type { ResolvedAccess } from '@/access/resolve'

type Teams = {
  payloadTeamId: number | null
  payloadTeamId2: number | null
}

export function canOpenTeam(access: ResolvedAccess | null, id: number | null) {
  return id != null && !!access && (access.canManagePeople || access.teamIds.has(id))
}

// The API always reports the first team's score. A bookmark may select the
// second team, but only a viewer with both sides gets to choose between them.
export function isSecondSide(
  scrim: Teams,
  access: ResolvedAccess | null,
  requested?: string | null,
) {
  return (
    canOpenTeam(access, scrim.payloadTeamId2) &&
    (!canOpenTeam(access, scrim.payloadTeamId) || requested === String(scrim.payloadTeamId2))
  )
}

export function scrimHref(scrimId: number, teamId: number | null) {
  return `/admin/scrim?scrimId=${scrimId}` + (teamId != null ? `&teamId=${teamId}` : '')
}

type Result = 'win' | 'loss' | 'draw' | null

export function mapResult(result: Result, secondSide: boolean): Result {
  if (!secondSide) return result
  if (result === 'win') return 'loss'
  if (result === 'loss') return 'win'
  return result
}

export function mapScore(score: string | null, secondSide: boolean) {
  if (!secondSide || !score) return score
  return score.replace(/^(\d+)\s*-\s*(\d+)$/, '$2-$1')
}
