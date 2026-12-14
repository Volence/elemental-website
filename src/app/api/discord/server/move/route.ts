import { channelGroup } from '@/discord/channelTypes'
import { NextRequest, NextResponse } from 'next/server'
import { ensureDiscordClient } from '@/discord/bot'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'
import { resolveGuildId, ServerResolutionError } from '@/discord/serverRegistry'

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  try {
    const { id, targetId, parentId, type, serverId } = await request.json()

    if (!id || !targetId || id === targetId || !['category', 'channel'].includes(type)) {
      return NextResponse.json({ error: 'Source and target IDs are required' }, { status: 400 })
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

    // Resolve both IDs against the same fresh snapshot. A drag only changes
    // position. Calling setParent here resets channel permission exceptions.
    const channels = await guild.channels.fetch()
    const channel = channels.get(id)
    const target = channels.get(targetId)
    if (!channel || !target || !('setPosition' in channel) || !('position' in target)) {
      return NextResponse.json({ error: 'Channels changed. Refresh and try again.' }, { status: 409 })
    }
    const group = channelGroup(channel.type)
    if (!group || (type === 'category') !== (group === 'category') ||
        group !== channelGroup(target.type) || channel.parentId !== target.parentId ||
        (type === 'channel' && channel.parentId !== parentId)) {
      return NextResponse.json({ error: 'Reorder within the same category and channel group. Voice channels are sorted separately.' }, { status: 400 })
    }
    await channel.setPosition(target.position)
    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Error moving:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to move' },
      { status: 500 }
    )
  }
}
