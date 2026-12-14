import { NextResponse } from 'next/server'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'

export async function POST() {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  try {
    if (!process.env.DISCORD_FACEIT_UPDATES_CHANNEL) {
      return NextResponse.json({ success: false, error: 'Set the FACEIT updates channel first.' }, { status: 400 })
    }
    const { updateFaceitChannel } = await import('@/discord/services/faceitUpdates')
    const count = await updateFaceitChannel()
    return NextResponse.json({ success: true, message: `Refreshed ${count} FACEIT team posts in order.` })
  } catch (error: any) {
    console.error('[API] Error in faceit-updates refresh-all:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to refresh FaceIt updates' },
      { status: 500 },
    )
  }
}
