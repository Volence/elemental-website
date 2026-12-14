import { PermissionFlagsBits, type EmbedBuilder, type Message, type TextChannel } from 'discord.js'
import { getPayload, type Payload } from 'payload'
import configPromise from '@payload-config'
import { ensureDiscordClient } from '../bot'
import { buildEnhancedTeamEmbed, buildStaffEmbed, getStaffRoleIcon } from '../utils/embeds'
import { ORG_ROLE_GROUP_LABELS } from '@/access/titles'
import { findPeopleWithTitles, groupPeopleByTitle } from '@/utilities/staffFromTitles'
import { withKeyedLock } from '@/utilities/keyedLock'
import { sortTeams } from '@/utilities/sortTeams'

export interface TeamCardOptions {
  teamId: string | number
  forceRepost?: boolean
}

const staffTitles = new Set([...Object.values(ORG_ROLE_GROUP_LABELS), 'Caster', 'Production']
  .map(label => `${getStaffRoleIcon(label)} ${label}`))

/** Only the bot's directory embeds are slots. Leave notes and other channel content alone. */
async function cardMessages(channel: TextChannel, botId: string): Promise<Message[]> {
  if (!channel.permissionsFor(botId)?.has(PermissionFlagsBits.ReadMessageHistory)) {
    throw new Error('Cannot check the existing server-info cards without Read Message History')
  }
  const cards: Message[] = []
  let before: string | undefined
  while (true) {
    const page = await channel.messages.fetch({ limit: 100, before })
    for (const message of page.values()) {
      if (message.author.id !== botId || message.interactionMetadata || message.content || message.embeds.length !== 1) continue
      const [embed] = message.embeds
      const team = embed.footer?.text === 'Last updated' && embed.url?.includes('/teams/')
      const staff = staffTitles.has(embed.title ?? '') && /^\d+ members?$/.test(embed.footer?.text ?? '')
      if (team || staff) cards.push(message)
    }
    if (page.size < 100) break
    before = page.lastKey()
  }
  // Discord returns newest first. Snowflakes exceed Number's safe integer range.
  return cards.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1)
}

async function staffCards(payload: Payload): Promise<EmbedBuilder[]> {
  const groups = groupPeopleByTitle(await findPeopleWithTitles(payload, 0))
  const cards: EmbedBuilder[] = []
  const crew = new Map<number, (typeof groups)[number]['members'][number]>()
  for (const g of groups) {
    if (g.group === 'organization' || g.group === 'department' || g.title === 'caster') {
      cards.push(buildStaffEmbed(ORG_ROLE_GROUP_LABELS[g.title] || g.label, g.members))
    } else if (g.group === 'production') {
      for (const member of g.members) {
        if (!crew.has(member.person.id) || member.isLead) crew.set(member.person.id, member)
      }
    }
  }
  if (crew.size) {
    const members = [...crew.values()].sort((a, b) => Number(b.isLead) - Number(a.isLead))
    cards.push(buildStaffEmbed('Production', members))
  }
  return cards
}

/**
 * Discord can't move a message. Reuse the existing messages in chronological order, editing
 * displaced cards and saving their new IDs. Re-read the channel inside the shared lock so a
 * FACEIT sync and a team save can't both replace the same missing card.
 */
async function syncCards(options?: Partial<TeamCardOptions>, rebuild = false) {
  const channelId = process.env.DISCORD_CARDS_CHANNEL
  if (!channelId) throw new Error('DISCORD_CARDS_CHANNEL not set')
  const client = await ensureDiscordClient()
  if (!client?.user) throw new Error('Discord bot is not connected')
  const channel = (await client.channels.fetch(channelId)) as TextChannel
  if (!channel?.isTextBased()) throw new Error('Cannot access the cards channel')

  const payload = await getPayload({ config: configPromise })
  const [slots, staff, result] = await Promise.all([
    cardMessages(channel, client.user.id),
    staffCards(payload),
    payload.find({ collection: 'teams', pagination: false, depth: 1, overrideAccess: true }),
  ])
  const teams = sortTeams(result.docs.filter(t => t.active))
  const target = Number(options?.teamId)
  const ids = new Map<number, string>()
  const saveId = async (id: number, discordCardMessageId: string | null) => {
    await payload.update({
      collection: 'teams', id, data: { discordCardMessageId },
      context: { skipDiscordUpdate: true }, overrideAccess: true,
    })
  }

  if (rebuild) {
    for (const message of slots) await message.delete()
    slots.length = 0
  } else if (options?.forceRepost) {
    const team = teams.find(t => t.id === target)
    const index = slots.findIndex(slot => slot.id === team?.discordCardMessageId && slot.embeds[0].title === team?.name)
    if (index >= 0) {
      const [old] = slots.splice(index, 1)
      await old.delete()
    }
  }

  for (const [i, embed] of staff.entries()) {
    const slot = slots[i]
    if (!slot) await channel.send({ embeds: [embed] })
    else if (!options || slot.embeds[0].title !== embed.data.title || slot.embeds[0].description !== embed.data.description) {
      await slot.edit({ embeds: [embed] })
    }
  }
  for (const [i, team] of teams.entries()) {
    const slot = slots[staff.length + i]
    let id = slot?.id
    if (!options || team.id === target || !slot || slot.id !== team.discordCardMessageId || slot.embeds[0].title !== team.name) {
      const embed = await buildEnhancedTeamEmbed(team, payload)
      const message = slot ? await slot.edit({ embeds: [embed] }) : await channel.send({ embeds: [embed] })
      id = message.id
    }
    if (id !== team.discordCardMessageId) await saveId(team.id, id)
    ids.set(team.id, id)
  }
  for (const extra of slots.slice(staff.length + teams.length)) await extra.delete()
  for (const team of result.docs) {
    if (!team.active && team.discordCardMessageId) await saveId(team.id, null)
  }
  return ids
}

const CARD_LOCK = 'discord-server-info'

export async function postOrUpdateTeamCard(options: TeamCardOptions): Promise<string | null> {
  if (!process.env.DISCORD_CARDS_CHANNEL) return null
  const ids = await withKeyedLock(CARD_LOCK, () => syncCards(options))
  return ids.get(Number(options.teamId)) ?? null
}

export async function updateAllTeamCards(): Promise<number> {
  const ids = await withKeyedLock(CARD_LOCK, () => syncCards())
  return ids.size
}

export async function refreshAllTeamCards(): Promise<void> {
  await withKeyedLock(CARD_LOCK, () => syncCards(undefined, true))
}

/** Refresh staff and displaced slots only. Leave correctly placed team embeds intact. */
export async function refreshStaffCards(): Promise<void> {
  await withKeyedLock(CARD_LOCK, () => syncCards({}))
}
