import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'
import { ensureDiscordClient } from '@/discord/bot'
import { registerCommandsForGuild } from '@/discord/commands/register'

/** POST /api/discord/servers/register — upsert a registry row for a guild the bot is in. */
export async function POST(request: NextRequest) {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  try {
    const { guildId, label, region, commandsOnly } = (await request.json()) as {
      commandsOnly?: boolean
      guildId?: string
      label?: string
      region?: string
    }
    if (!guildId || (!label && !commandsOnly)) {
      return NextResponse.json({ success: false, error: 'guildId and label are required' }, { status: 400 })
    }

    const client = await ensureDiscordClient()
    if (!client || !client.guilds.cache.has(guildId)) {
      return NextResponse.json({ success: false, error: 'Bot is not a member of that guild' }, { status: 400 })
    }

    const { payload } = auth.data
    const existing = await payload.find({
      collection: 'discord-servers',
      where: { guildId: { equals: guildId } },
      limit: 1,
    })

    const primary = guildId === process.env.DISCORD_GUILD_ID
    if (commandsOnly) {
      if (!primary && !existing.docs[0]?.active) {
        return NextResponse.json({ success: false, error: 'Register an active server first.' }, { status: 400 })
      }
      const commandStatus = await registerCommandsForGuild(guildId, primary ? 'primary' : 'region')
      return NextResponse.json({ success: true, commandStatus })
    }
    if (!label?.trim()) return NextResponse.json({ success: false, error: 'Enter a server label.' }, { status: 400 })

    let doc
    if (existing.docs.length > 0) {
      doc = await payload.update({
        collection: 'discord-servers',
        id: existing.docs[0].id,
        data: { label, region: region ?? null, active: true },
      })
    } else {
      doc = await payload.create({
        collection: 'discord-servers',
        data: { label, guildId, region: region ?? null, isPrimary: primary, active: true },
      })
    }
    const commandStatus = await registerCommandsForGuild(guildId, primary ? 'primary' : 'region')
    return NextResponse.json({
      success: true,
      server: { id: doc.id, label: doc.label, guildId: doc.guildId },
      commandStatus,
    })
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || 'Failed to register server' }, { status: 500 })
  }
}
