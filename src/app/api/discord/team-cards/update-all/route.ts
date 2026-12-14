import { NextResponse } from 'next/server'
import { authenticateWithAccess, requireAdminAccess } from '@/utilities/apiAuth'

/**
 * POST /api/discord/team-cards/update-all
 *
 * Repair the order of existing cards in place, adding only missing cards.
 */
export async function POST(request: Request) {
  const auth = await authenticateWithAccess()
  if (!auth.success) return auth.response
  const adminCheck = requireAdminAccess(auth.data.access)
  if (adminCheck) return adminCheck

  try {
    const { updateAllTeamCards } = await import('@/discord/services/teamCards')
    const updated = await updateAllTeamCards()
    return NextResponse.json({
      success: true,
      message: `Updated ${updated} active team cards in order.`,
      stats: { total: updated, updated, failed: 0 },
    })
  } catch (error: any) {
    console.error('[API] Error in update-all:', error)
    return NextResponse.json({ 
      error: error.message || 'Failed to update team cards' 
    }, { status: 500 })
  }
}
