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
    const { id, type, serverId, childIds } = await request.json()

    if (!id || !type) {
      return NextResponse.json({ error: 'ID and type are required' }, { status: 400 })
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

    const channels = await guild.channels.fetch()
    const channel = channels.get(id)
    if (!channel) {
      return NextResponse.json({ error: 'Channel/Category not found' }, { status: 404 })
    }

    if (type === 'category') {
      if (channel.type !== ChannelType.GuildCategory) {
        return NextResponse.json({ error: 'Not a category' }, { status: 400 })
      }

      const children = [...channels.values()].filter(ch => ch?.parentId === id)
      if (!Array.isArray(childIds) || childIds.length !== children.length ||
          children.some(child => !child || !childIds.includes(child.id))) {
        return NextResponse.json({ error: 'Category contents changed. Review the refreshed list before deleting.' }, { status: 409 })
      }

      let deletedChannels = 0
      try {
        for (const child of children) {
          if (!child) continue
          await child.delete(`Deleting category "${channel.name}" and its contents`)
          deletedChannels++
        }
        await channel.delete()
      } catch (err) {
        return NextResponse.json({
          error: `Deleted ${deletedChannels} of ${children.length} channels. Category deletion incomplete. ${(err as Error).message}`,
          deletedChannels,
        }, { status: 502 })
      }
      return NextResponse.json({ success: true, deletedChannels })
    }

    // For regular channels, just delete
    if (type === 'channel' && channel.type !== ChannelType.GuildCategory) {
      await channel.delete()
      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: 'Invalid type' }, { status: 400 })
  } catch (error: any) {
    console.error('Error deleting:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to delete' },
      { status: 500 }
    )
  }
}
