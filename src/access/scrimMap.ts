import prisma from '@/lib/prisma'
import type { UserScope } from './scrimScope'

/** Map tabs and replay share the parent scrim's visibility. PUG maps also
 * power the signed-in match viewer outside the team analytics area. */
export async function mayViewMap(scope: UserScope, mapId: number) {
  if (scope.isFullAccess) return true
  const visible = await prisma.scrim.findFirst({
    where: {
      maps: { some: { mapData: { some: { id: mapId } } } },
      OR: [
        { payloadTeamId: { in: scope.teamIds } },
        { payloadTeamId2: { in: scope.teamIds } },
        { pugLobbyId: { not: null } },
        ...(scope.canUploadExternalScrims && scope.ownerKey
          ? [{ externalTeamName: { not: null }, creatorEmail: scope.ownerKey }]
          : []),
      ],
    },
    select: { id: true },
  })
  return !!visible
}

export function mayEditScore(scope: UserScope, team1: number | null, team2: number | null) {
  return scope.isFullAccess || [team1, team2].some(id => id != null && scope.teamIds.includes(id))
}
