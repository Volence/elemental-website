import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import { sql } from 'drizzle-orm'
import configPromise from '@payload-config'

export const dynamic = 'force-dynamic'

// /api/health handles liveness. This probe also exercises the production
// database connection and the columns required by scheduling, login and sync.
// LIMIT 0 validates names and read access without scanning or returning rows.
export async function GET() {
  try {
    const payload = await getPayload({ config: configPromise })
    await payload.db.drizzle.execute(sql`
      SELECT
        (SELECT reset_password_requested_at FROM people LIMIT 0),
        (SELECT current_faceit_league_id FROM teams LIMIT 0),
        (SELECT discord_faceit_update_message_id FROM teams LIMIT 0),
        (SELECT faceit_league_id FROM faceit_seasons LIMIT 0),
        (SELECT faceit_match_id FROM faceit_seasons_archived_matches LIMIT 0),
        (SELECT faceit_match_id FROM matches LIMIT 0),
        (SELECT broadcast_aired_at FROM matches LIMIT 0),
        (SELECT faceit_room_id FROM matches LIMIT 0),
        (SELECT production_workflow_include_in_schedule FROM matches LIMIT 0),
        (SELECT schedule_type FROM discord_polls LIMIT 0),
        (SELECT id FROM availability_calendars LIMIT 0),
        (SELECT id FROM scrim_maps LIMIT 0),
        (SELECT id FROM pug_lobbies LIMIT 0)
    `)
    if (process.env.DEPLOY_PROBE_ONLY !== 'true' && process.env.DISCORD_BOT_TOKEN) {
      const { getDiscordClient } = await import('@/discord/bot')
      if (!getDiscordClient()?.isReady()) {
        return NextResponse.json({ status: 'waiting-for-discord' }, { status: 503 })
      }
    }
    return NextResponse.json({
      status: 'ready',
      collections: Object.keys(payload.collections).length,
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error('[Readiness] Startup or database check failed', error)
    return NextResponse.json({ status: 'unavailable' }, { status: 503 })
  }
}
