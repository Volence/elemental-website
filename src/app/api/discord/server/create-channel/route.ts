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
    const { name, type, parentId, serverId } = await request.json()

    if (!validDiscordName(name) || ![0, 2, 15].includes(type)) {
      return NextResponse.json({ error: 'Enter a name of 1–100 characters and select text, voice or forum.' }, { status: 400 })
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

    if (parentId != null) {
      const parent = (await guild.channels.fetch()).get(parentId)
      if (parent?.type !== ChannelType.GuildCategory) {
        return NextResponse.json({ error: 'Choose a category in the selected server.' }, { status: 400 })
      }
    }

    const channel = await guild.channels.create({
      name: name.trim(),
      type,
      parent: parentId || null,
    })

    return NextResponse.json({ 
      success: true, 
      channel: {
        id: channel.id,
        name: channel.name,
        type: channel.type,
      }
    })
  } catch (error: any) {
    console.error('Error creating channel:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to create channel' },
      { status: 500 }
    )
  }
}
