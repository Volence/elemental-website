import { NextRequest, NextResponse } from 'next/server'
import { ensureDiscordClient } from '@/discord/bot'
import { ChannelType, PermissionFlagsBits } from 'discord.js'
import { channelGroup, validDiscordName } from '@/discord/channelTypes'
import { withKeyedLock } from '@/utilities/keyedLock'
import { creationProgress, CreationConflict } from '@/discord/services/creationProgress'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'
import { resolveGuildId, ServerResolutionError } from '@/discord/serverRegistry'

/**
 * POST /api/discord/templates/apply
 * Create a new category from a template
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  try {
    const client = await ensureDiscordClient()
    if (!client) {
      return NextResponse.json(
        { error: 'Discord client not available' },
        { status: 500 },
      )
    }

    const body = await req.json()
    const { templateId, categoryName, isPrivate, customizedChannels, serverId } = body

    let guildId: string
    try {
      guildId = await resolveGuildId(serverId)
    } catch (e) {
      if (e instanceof ServerResolutionError) {
        return NextResponse.json({ error: e.message }, { status: 400 })
      }
      throw e
    }

    if (!templateId || !validDiscordName(categoryName)) {
      return NextResponse.json(
        { error: 'templateId and categoryName are required' },
        { status: 400 },
      )
    }

    // Fetch template from database
    const payload = await getPayload({ config: configPromise })
    const template = await payload.findByID({
      collection: 'discord-category-templates',
      id: templateId,
    })

    if (!template || !template.templateData) {
      return NextResponse.json({ error: 'Template not found' }, { status: 404 })
    }

    const guild = await client.guilds.fetch(guildId)
    if (!guild) {
      return NextResponse.json({ error: 'Guild not found' }, { status: 404 })
    }

    const templateData = template.templateData as any

    const channels = customizedChannels ?? templateData.channels
    if (!Array.isArray(channels) || channels.length > 50 || channels.some(c =>
      !validDiscordName(c?.name) || !channelGroup(c.type) || c.type === ChannelType.GuildCategory)) {
      return NextResponse.json({ error: 'Check channel types and names (1–100 characters). A category can contain up to 50 channels.' }, { status: 400 })
    }

    const everyone = guild.roles.everyone.id
    const roles = await guild.roles.fetch()
    const permissions = new Map<string, Record<string, boolean>>()
    for (const rule of templateData.roles ?? []) {
      const name = rule.name?.trim().toLowerCase()
      const matches = roles.filter(r => r.name.trim().toLowerCase() === name)
      const id = name === '@everyone' ? everyone
        : roles.get(rule.id)?.id ?? (matches.size === 1 ? matches.first()?.id : undefined)
      if (!id || permissions.has(id)) {
        return NextResponse.json({ error: `Cannot uniquely match role "${rule.name || 'unnamed'}". Edit the template for this server.` }, { status: 400 })
      }
      permissions.set(id, { ...rule.permissions })
    }
    if (isPrivate) permissions.set(everyone, { ...permissions.get(everyone), ViewChannel: false })

    const permissionOverwrites: Array<{ id: string; type: 0; allow: bigint[]; deny: bigint[] }> = []
    for (const [id, rules] of permissions) {
      const allow: bigint[] = [], deny: bigint[] = []
      for (const [name, enabled] of Object.entries(rules)) {
        if (enabled == null) continue
        // Legacy templates used CreatePosts for the forum SendMessages permission.
        const flag = PermissionFlagsBits[(name === 'CreatePosts' ? 'SendMessages' : name) as keyof typeof PermissionFlagsBits]
        if (typeof flag !== 'bigint' || typeof enabled !== 'boolean') {
          return NextResponse.json({ error: `Invalid permission: ${name}` }, { status: 400 })
        }
        if (name === 'CreatePosts' && rules.SendMessages != null) continue
        ;(enabled ? allow : deny).push(flag)
      }
      permissionOverwrites.push({ id, type: 0 as const, allow, deny })
    }

    const name = categoryName.trim()
    const plan = channels.map(c => ({ name: c.name.trim(), type: c.type }))
    const key = `discord-template:${guildId}:${name.toLowerCase()}`
    return await withKeyedLock(key, async () => {
      const progress = await creationProgress(payload, key, { templateId, name, plan, permissions: [...permissions] })
      const existing = await guild.channels.fetch()
      if (!progress.ids.category && existing.some(c => c?.type === ChannelType.GuildCategory && c.name.toLowerCase() === name.toLowerCase())) {
        throw new CreationConflict('A category with this name already exists. Check the server or choose a different name.')
      }
      const reason = `Created from template: ${template.name}`
      const category = await progress.step('category', id => {
        const c = existing.get(id)
        return c?.type === ChannelType.GuildCategory && c.name === name ? c : null
      }, () => guild.channels.create({ name, type: ChannelType.GuildCategory, permissionOverwrites, reason }))
      const createdChannels = []
      for (const [index, spec] of plan.entries()) {
        const channel = await progress.step(`channel-${index}`, id => {
          const c = existing.get(id)
          return c && c.type === spec.type && c.parentId === category.id ? c : null
        }, () => guild.channels.create({ ...spec, parent: category.id, reason }))
        createdChannels.push({ id: channel.id, name: channel.name, type: channel.type })
      }
      await progress.finish()
      return NextResponse.json({ success: true, category: { id: category.id, name }, channels: createdChannels })
    })
  } catch (error) {
    const message = (error as Error).message
    if (error instanceof CreationConflict) return NextResponse.json({ error: message }, { status: 409 })
    return NextResponse.json({ error: `Setup incomplete. ${message} Retry with the same settings to resume.` }, { status: 502 })
  }
}
