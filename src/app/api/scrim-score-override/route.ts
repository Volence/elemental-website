import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { getUserScope } from '@/access/scrimScope'
import { mayEditScore } from '@/access/scrimMap'
import { authError } from '@/utilities/apiAuth'

/**
 * PATCH /api/scrim-score-override
 * Body: { mapDataId: number, score: string | null }
 * Sets or clears a manual score override on a scrim map.
 * Score format: "N - N" (e.g. "3 - 1")
 */
export async function PATCH(req: NextRequest) {
  try {
    const scope = await getUserScope()
    if (!scope) {
      return authError(401, 'Unauthorized')
    }

    const body = await req.json().catch(() => null)
    const { mapDataId, score } = body ?? {}
    if (!Number.isInteger(mapDataId) || mapDataId < 1 || mapDataId > 2147483647) {
      return authError(400, 'A valid map ID is required')
    }
    const match = typeof score === 'string' ? score.trim().match(/^(\d+)\s*-\s*(\d+)$/) : null
    if (score !== null && (!match || !match.slice(1).every(s => Number.isSafeInteger(Number(s))))) {
      return authError(400, 'Enter both scores as whole numbers, for example 3 - 1.')
    }
    const normalizedScore = match ? `${Number(match[1])} - ${Number(match[2])}` : null

    // Verify the map data exists and get its parent scrim for team scoping
    const mapData = await prisma.scrimMapData.findUnique({
      where: { id: mapDataId },
      select: { scrimId: true },
    })
    if (!mapData) {
      return NextResponse.json({ error: 'Map data not found' }, { status: 404 })
    }

    const scrim = await prisma.scrim.findUnique({ where: { id: mapData.scrimId } })
    if (!scrim) {
      return NextResponse.json({ error: 'Scrim not found' }, { status: 404 })
    }

    if (!mayEditScore(scope, scrim.payloadTeamId, scrim.payloadTeamId2)) return authError(403, 'Forbidden')

    await prisma.scrimMapData.update({
      where: { id: mapDataId },
      data: { score_override: normalizedScore },
    })

    return NextResponse.json({ success: true, mapDataId, score: normalizedScore })
  } catch (error) {
    console.error('[scrim-score-override] Error:', error)
    return NextResponse.json({ error: 'Could not save the score. Please try again.' }, { status: 500 })
  }
}
