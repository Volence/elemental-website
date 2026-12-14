import { validDiscordName } from '@/discord/channelTypes'
import { NextRequest, NextResponse } from 'next/server'
import { ensureDiscordClient } from '@/discord/bot'
import { ChannelType } from 'discord.js'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'
import { resolveGuildId, ServerResolutionError } from '@/discord/serverRegistry'

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  try {
    const { id, name, type, serverId } = await request.json()

    if (!id || !validDiscordName(name) || !['category', 'channel'].includes(type)) {
      return NextResponse.json({ error: 'Select a channel or category and use a name of 1–100 characters.' }, { status: 400 })
    }

    const client = await ensureDiscordClient()
    if (!client) {
      return NextResponse.json({ error: 'Discord client not initialized' }, { status: 500 })
    }

    let guildId: string
    try {
      guildId = await resolveGuildId(serverId)
    } catch (e) {
      if (e instanceof ServerResolutionError) return NextResponse.json({ error: e.message }, { status: 400 })
      throw e
    }
    const guild = await client.guilds.fetch(guildId)
    if (!guild) {
      return NextResponse.json({ error: 'Guild not found' }, { status: 404 })
    }

    // Fetch channel/category from Discord API instead of cache
    let channel
    try {
      channel = await guild.channels.fetch(id)
    } catch (fetchError) {
      console.error('Failed to fetch channel:', fetchError)
      return NextResponse.json({ error: 'Channel not found' }, { status: 404 })
    }

    if (!channel) {
      return NextResponse.json({ error: 'Channel not found' }, { status: 404 })
    }

    // Rename the channel/category
    try {
      if ((type === 'category') !== (channel.type === ChannelType.GuildCategory)) {
        return NextResponse.json({ error: 'Channel type changed. Refresh the server.' }, { status: 400 })
      }

      await channel.setName(name.trim())
      
      return NextResponse.json({ success: true, name: channel.name })
    } catch (renameError: any) {
      console.error('Failed to rename:', renameError)
      return NextResponse.json(
        { error: `Failed to rename: ${renameError.message}` },
        { status: 500 }
      )
    }
  } catch (error: any) {
    console.error('Error renaming:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to rename' },
      { status: 500 }
    )
  }
}
