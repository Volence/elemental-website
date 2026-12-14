import { NextRequest, NextResponse } from 'next/server'
import { ensureDiscordClient } from '@/discord/bot'
import { withKeyedLock } from '@/utilities/keyedLock'
import { creationProgress, CreationConflict } from '@/discord/services/creationProgress'
import { ChannelType, PermissionFlagsBits, type Role } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'
import { resolveGuildId, ServerResolutionError } from '@/discord/serverRegistry'

/**
 * Lighten a hex color by a given amount (0-1)
 */
function lightenColor(hex: string, amount: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.substring(0, 2), 16)
  const g = parseInt(h.substring(2, 4), 16)
  const b = parseInt(h.substring(4, 6), 16)

  const lr = Math.min(255, Math.round(r + (255 - r) * amount))
  const lg = Math.min(255, Math.round(g + (255 - g) * amount))
  const lb = Math.min(255, Math.round(b + (255 - b) * amount))

  return `#${lr.toString(16).padStart(2, '0')}${lg.toString(16).padStart(2, '0')}${lb.toString(16).padStart(2, '0')}`
}

/**
 * Convert hex color to Discord integer color
 */
function hexToInt(hex: string): number {
  return parseInt(hex.replace('#', ''), 16)
}

/**
 * Channel definitions for team provisioning.
 * 
 * PERMISSION MODEL:
 * - Category-level permissions serve as DEFAULT for all channels
 * - Only per-channel EXCEPTIONS are defined here (overrides that differ from category defaults)
 * 
 * Category defaults:
 *   @everyone:     deny ViewChannel (private category)
 *   Team role:     allow View, Send, Connect, threads
 *   Access role:   allow View, Send, Connect, threads
 *   Shared roles:  allow Send, Connect, threads (NOT View - view comes from Team/Access)
 */
const CHANNEL_DEFS: Array<{
  nameTemplate: (n: string) => string
  type: ChannelType
  exceptions?: {
    team?: { deny: bigint[] }
    access?: { deny: bigint[] }
  }
  forumPosts?: (n: string) => string[]
}> = [
  {
    nameTemplate: (n: string) => `💬・${n.toLowerCase()}-chat`,
    type: ChannelType.GuildText,
    // No exceptions - inherits all category defaults
  },
  {
    nameTemplate: (n: string) => `📣・${n.toLowerCase()}-announcements`,
    type: ChannelType.GuildText,
    // Exception: Team and Access can't send messages (read-only for regular members)
    // Managers/Coaches/Captains CAN send (inherited from category-level allow)
    exceptions: {
      team: { deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.CreatePublicThreads] },
      access: { deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.CreatePublicThreads] },
    },
  },
  {
    nameTemplate: (n: string) => `📌・${n.toLowerCase()}-public-threads`,
    type: ChannelType.GuildForum,
    // No exceptions - inherits all category defaults
    forumPosts: (n: string) => [
      `${n} Player Info`,
      `${n} Calendar`,
      `${n} Availability`,
      `${n} Schedule`,
    ],
  },
  {
    nameTemplate: (n: string) => `🎯・${n.toLowerCase()}-private-threads`,
    type: ChannelType.GuildForum,
    // Exception: Access role can't see private threads
    exceptions: {
      access: { deny: [PermissionFlagsBits.ViewChannel] },
    },
    forumPosts: (n: string) => [
      `${n} Coaching`,
      `${n} Scrim Codes`,
    ],
  },
  {
    nameTemplate: (n: string) => `🌀・${n.toLowerCase()}-private-chat`,
    type: ChannelType.GuildText,
    // Exception: Access role can't see private chat
    exceptions: {
      access: { deny: [PermissionFlagsBits.ViewChannel] },
    },
  },
  {
    nameTemplate: (n: string) => `🎙・${n} VC`,
    type: ChannelType.GuildVoice,
    // No exceptions - inherits all category defaults
  },
  {
    nameTemplate: (n: string) => `🎧・${n} Private`,
    type: ChannelType.GuildVoice,
    // Exception: Access can't see Private VC
    exceptions: {
      access: { deny: [PermissionFlagsBits.ViewChannel] },
    },
  },
]

/**
 * Shared role names that get Send + Connect at the category level.
 * These roles control PARTICIPATION but NOT visibility.
 * Visibility is always controlled through Team or Access roles.
 */
const SHARED_ROLE_NAMES = ['Managers', 'Coaches', 'Team Captains', 'Trial Manager', 'Trial Coach']

/**
 * POST /api/discord/provision-team
 * One-click Discord provisioning: creates 2 roles, 1 category, 7 channels,
 * 6 default forum posts, and saves everything back to the team record.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  try {
    const client = await ensureDiscordClient()
    if (!client) {
      return NextResponse.json({ error: 'Discord client not available' }, { status: 500 })
    }

    const body = await req.json()
    const { teamId, emoji, serverId } = body

    let guildId: string
    try {
      guildId = await resolveGuildId(serverId)
    } catch (e) {
      if (e instanceof ServerResolutionError) {
        return NextResponse.json({ error: e.message }, { status: 400 })
      }
      throw e
    }

    if (!Number.isSafeInteger(Number(teamId)) || Number(teamId) <= 0) {
      return NextResponse.json({ error: 'teamId is required' }, { status: 400 })
    }

    if (emoji != null && typeof emoji !== 'string') {
      return NextResponse.json({ error: 'Invalid category emoji' }, { status: 400 })
    }
    return await withKeyedLock(`provision:${Number(teamId)}`, () =>
      provisionTeam(client, guildId, Number(teamId), emoji?.trim() || '⚡'))
  } catch (error) {
    const conflict = error instanceof CreationConflict
    const message = (error as Error).message
    return NextResponse.json({
      error: conflict ? message : `Setup incomplete. ${message} Retry with the same team and server to resume.`,
    }, { status: conflict ? 409 : 502 })
  }
}

async function provisionTeam(
  client: NonNullable<Awaited<ReturnType<typeof ensureDiscordClient>>>, guildId: string, teamId: number, teamEmoji: string,
) {
  // 1. Fetch team data
  const payload = await getPayload({ config: configPromise })
  const team = await payload.findByID({ collection: 'teams', id: teamId, depth: 0 })
  if (!team) {
    return NextResponse.json({ error: 'Team not found' }, { status: 404 })
  }

  if (team.discordProvisioned || team.discordTeamRoleId || team.discordAccessRoleId || team.discordCategoryId ||
      Object.values(team.discordThreads || {}).some(Boolean)) {
    throw new CreationConflict('This team already has Discord links. Review them in Teams before provisioning.')
  }
  const teamName = team.name.trim()
  const primaryColor = team.brandingPrimary || ''
  const categoryName = `${teamEmoji}|====== T. ${teamName} ======|${teamEmoji}`
  if (!teamName || categoryName.length > 100 || !/^#?[0-9a-f]{6}$/i.test(primaryColor)) {
    return NextResponse.json({ error: 'Use a six-digit team color and a category name of 1–100 characters.' }, { status: 400 })
  }
  const accessColor = lightenColor(primaryColor, 0.2)
  const guild = await client.guilds.fetch(guildId)
  const [roles, channels] = await Promise.all([guild.roles.fetch(), guild.channels.fetch()])
  const progress = await creationProgress(payload, `discord-provision:${teamId}`, { guildId, categoryName, primaryColor })
  const reason = `Provisioned via ELMT Admin for team: ${teamName}`
  const teamRoleName = `Team ${teamName}`
  const accessRoleName = `${teamName} Access`
  if (roles.some(r => [teamRoleName, accessRoleName].includes(r.name) && !Object.values(progress.ids).includes(r.id)) ||
      channels.some(c => c?.type === ChannelType.GuildCategory && c.name === categoryName && c.id !== progress.ids.category)) {
    throw new CreationConflict('Matching roles or a category already exist in Discord. Check the server before creating duplicates.')
  }
  const sharedRoles = SHARED_ROLE_NAMES.flatMap(name => {
    const matches = [...roles.values()].filter(role => role.name === name)
    if (matches.length > 1) throw new CreationConflict(`More than one role is named "${name}". Choose unique names first.`)
    return matches
  })
  const createRole = (key: string, name: string, color: string) =>
    progress.step<Role>(key, id => roles.get(id)?.name === name ? roles.get(id) : null,
      () => guild.roles.create({ name, color: hexToInt(color), reason }))
  const teamRole = await createRole('team', teamRoleName, primaryColor)
  const accessRole = await createRole('access', accessRoleName, accessColor)

  // 4. Create category with base permissions
  //    @everyone:    deny ViewChannel (makes category private)
  //    Team role:    allow View, Send, Connect, threads
  //    Access role:  allow View, Send, Connect, threads
  //    Shared roles: allow Send, Connect, threads (NOT View)
  const categoryPerms: Array<{ id: string; type: 0; allow?: bigint[]; deny?: bigint[] }> = [
    {
      id: guild.roles.everyone.id,
      type: 0,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: teamRole.id,
      type: 0,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ],
    },
    {
      id: accessRole.id,
      type: 0,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ],
    },
  ]

  // Shared roles: Send + Connect (NOT View - view is tied to Team/Access assignment)
  for (const role of sharedRoles) {
    categoryPerms.push({
      id: role.id,
      type: 0,
      allow: [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ],
    })
  }

  const category = await progress.step('category', id => {
    const found = channels.get(id)
    return found?.type === ChannelType.GuildCategory && found.name === categoryName ? found : null
  }, () => guild.channels.create({ name: categoryName, type: ChannelType.GuildCategory, permissionOverwrites: categoryPerms, reason }))

  const createdChannels: Array<{ id: string; name: string; type: number }> = []
  const forumThreadIds: Record<string, string> = {}
  const fields: Record<string, string> = {
    Availability: 'availabilityThreadId', Calendar: 'calendarThreadId',
    Schedule: 'scheduleThreadId', 'Scrim Codes': 'scrimCodesThreadId',
  }
  for (const [index, def] of CHANNEL_DEFS.entries()) {
    const channelName = def.nameTemplate(teamName)
    // Apply exceptions in the creation request, so private rooms are never briefly visible.
    const overwrites = categoryPerms.map(rule => {
      const exception = rule.id === teamRole.id ? def.exceptions?.team
        : rule.id === accessRole.id ? def.exceptions?.access : null
      if (!exception) return rule
      return { ...rule, deny: exception.deny, allow: rule.allow?.filter(flag => !exception.deny.includes(flag)) }
    })
    const channel = await progress.step(`channel-${index}`, id => {
      const found = channels.get(id)
      return found?.type === def.type && found.parentId === category.id ? found : null
    }, () => guild.channels.create({
      name: channelName, type: def.type as ChannelType.GuildText, parent: category.id,
      permissionOverwrites: def.exceptions ? overwrites : undefined, reason,
    }))
    createdChannels.push({ id: channel.id, name: channel.name, type: channel.type })
    if (channel.type !== ChannelType.GuildForum || !def.forumPosts) continue
    for (const postName of def.forumPosts(teamName)) {
      const label = postName.slice(teamName.length + 1)
      const thread = await progress.step(label, async id => {
        const found = await guild.channels.fetch(id, { force: true })
        return found?.isThread() && found.parentId === channel.id ? found : null
      }, () => channel.threads.create({
        name: postName, message: { content: `${postName} - created automatically during team provisioning.`, allowedMentions: { parse: [] } }, reason,
      }))
      if (fields[label]) forumThreadIds[fields[label]] = thread.id
    }
  }

  // 7. Save everything back to the team record
  const updateData: Record<string, any> = {
    discordTeamRoleId: teamRole.id,
    discordAccessRoleId: accessRole.id,
    discordCategoryId: category.id,
    discordProvisioned: true,
    discordEmoji: teamEmoji,
  }

  // Save forum thread IDs to discordThreads group
  if (Object.keys(forumThreadIds).length > 0) {
    updateData.discordThreads = {
      ...(team.discordThreads as any || {}),
      ...forumThreadIds,
    }
  }

  await payload.update({
    collection: 'teams',
    id: teamId,
    data: updateData,
    context: { skipDiscordUpdate: true }, // Don't trigger team card refresh
  })

  await progress.finish().catch(err => console.error('[Provision] Could not remove completed progress', err))

  return NextResponse.json({
    success: true,
    team: { id: teamId, name: teamName },
    roles: {
      team: { id: teamRole.id, name: teamRole.name, color: primaryColor },
      access: { id: accessRole.id, name: accessRole.name, color: accessColor },
    },
    category: { id: category.id, name: category.name },
    channels: createdChannels,
    forumThreadIds,
    sharedRolesApplied: sharedRoles.map(r => r.name),
    missingSharedRoles: SHARED_ROLE_NAMES.filter(name => !sharedRoles.some(r => r.name === name)),
    colorInfo: {
      primary: primaryColor,
      accessColor,
      note: 'To set gradient colors in Discord: Server Settings → Roles → select role → Role Styles → Gradient',
    },
  })
}
