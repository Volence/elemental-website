import { retiredFromProduction } from '@/utilities/productionEligibility'
import { createHash } from 'node:crypto'
import { matchDay } from '../utils/matchCommands'
import {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type ButtonInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { resolveAccessForUser } from '@/access'
import {
  DEFAULT_STREAM_CHANNELS,
  DEFAULT_STREAM_PING_ROLE_ID,
  formatStreamAnnouncement,
  homeTeamName,
  opponentName,
  type ScheduleMatch,
} from '@/utilities/productionSchedulePost'
import { readState, STREAM_ANNOUNCE_PREFIX } from '../services/productionSchedulePost'

/**
 * The Announce buttons on the staff broadcast schedule post. Pressing one asks (privately)
 * which stream the match is on, then posts a single "We're LIVE" message with the stream
 * ping to the announcements channel.
 */

export const STREAM_ANNOUNCE_PICK_PREFIX = 'stream_announce_pick:'

interface StreamChannel {
  label: string
  url: string
}

async function loadSettings() {
  const payload = await getPayload({ config: configPromise })
  const global: any = await payload.findGlobal({ slug: 'production-dashboard', depth: 0, overrideAccess: true })
  const listed: StreamChannel[] = (global?.streamChannels ?? []).filter((c: any) => c?.label && c?.url)
  return {
    payload,
    state: readState(global),
    channels: listed.length > 0 ? listed : DEFAULT_STREAM_CHANNELS,
    pingRoleId: (global?.streamPingRoleId as string | null) || DEFAULT_STREAM_PING_ROLE_ID,
    announceChannelId: (global?.schedulePublicChannelId as string | null) || null,
  }
}

/** Production staff only, matched through the clicker's linked Discord account. */
async function isProductionStaff(payload: Awaited<ReturnType<typeof getPayload>>, discordUserId: string): Promise<boolean> {
  const found = await payload.find({
    collection: 'people',
    where: { discordId: { equals: discordUserId } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const person = found.docs[0] as any
  if (!person || person.isInactive || person.mergedInto) return false
  const access = await resolveAccessForUser(payload, person)
  return !!access && (access.isAdmin || access.departments.production !== 'none')
}

// A menu can stay open across a schedule refresh or settings edit. Store
// compact identities rather than array positions or long URLs in Discord.
type Settings = Awaited<ReturnType<typeof loadSettings>>
function fingerprint(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('base64url').slice(0, 16)
}

function menuId(messageId: string, match: ScheduleMatch, settings: Settings) {
  const version = fingerprint(match.date, homeTeamName(match), opponentName(match),
    settings.announceChannelId, settings.pingRoleId)
  return `${STREAM_ANNOUNCE_PICK_PREFIX}${match.id}:${messageId}:${version}`
}

function streamId(stream: StreamChannel) {
  return fingerprint(stream.label, stream.url)
}

async function currentMatch(settings: Settings, id: number, messageId: string) {
  if (!settings.state.staffMessageIds.includes(messageId) || !settings.state.matchIds.includes(id)) return null
  const match = await settings.payload.findByID({
    collection: 'matches', id, depth: 1, overrideAccess: true, disableErrors: true,
  })
  const pw = match?.productionWorkflow
  if (!match || match.status !== 'scheduled' || new Date(match.date) < matchDay().start ||
    !pw?.includeInSchedule || pw.isArchived || !['partial', 'full'].includes(pw.coverageStatus ?? '')) return null
  const home = match.team1Type === 'external' ? null : match.team1Internal ?? match.team
  const away = match.team2Type === 'internal' ? match.team2Internal : null
  if ([home, away].some(team => team && typeof team === 'object' && retiredFromProduction(team))) return null
  return match
}

export async function handleStreamAnnounceButton(interaction: ButtonInteraction): Promise<void> {
  await interaction.deferReply({ ephemeral: true })
  const matchId = Number(interaction.customId.slice(STREAM_ANNOUNCE_PREFIX.length))
  const settings = await loadSettings()
  const { payload, channels } = settings

  if (!(await isProductionStaff(payload, interaction.user.id))) {
    await interaction.editReply('Only production staff can announce streams.')
    return
  }
  const match = await currentMatch(settings, matchId, interaction.message.id)
  if (!match) {
    await interaction.editReply('This broadcast is no longer on the current schedule. Check the latest staff post.')
    return
  }

  const menu = new StringSelectMenuBuilder()
    .setCustomId(menuId(interaction.message.id, match, settings))
    .setPlaceholder('Which stream is it on?')
    .addOptions(
      Array.from(new Map(channels.map(c => [streamId(c), c])).values()).slice(0, 25).map(c =>
        new StringSelectMenuOptionBuilder().setLabel(c.label.slice(0, 100)).setDescription(c.url.slice(0, 100)).setValue(streamId(c)),
      ),
    )
  await interaction.editReply({
    content: `Announce **${homeTeamName(match)} vs ${opponentName(match)}** as live on:`,
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  })
}

export async function handleStreamAnnouncePick(interaction: StringSelectMenuInteraction): Promise<void> {
  await interaction.deferUpdate()
  const [id, messageId] = interaction.customId.slice(STREAM_ANNOUNCE_PICK_PREFIX.length).split(':')
  const settings = await loadSettings()
  const { payload, channels, pingRoleId, announceChannelId } = settings

  if (!(await isProductionStaff(payload, interaction.user.id))) {
    await interaction.editReply({ content: 'Only production staff can announce streams.', components: [] })
    return
  }
  const stream = channels.find(c => streamId(c) === interaction.values[0])
  const match = await currentMatch(settings, Number(id), messageId)
  if (!stream || !match || menuId(messageId, match, settings) !== interaction.customId) {
    await interaction.editReply({ content: 'The schedule or stream settings changed. Press Announce on the latest staff post.', components: [] })
    return
  }
  if (!announceChannelId) {
    await interaction.editReply({
      content: 'No announcements channel is set in Production Dashboard settings.',
      components: [],
    })
    return
  }

  const channel = await interaction.client.channels.fetch(announceChannelId).catch(() => null)
  if (!channel || !('send' in channel)) {
    await interaction.editReply({ content: `Can't post in the announcements channel (${announceChannelId}).`, components: [] })
    return
  }
  const sent = await (channel as any).send({
    content: formatStreamAnnouncement(match, stream.url, pingRoleId),
    allowedMentions: { roles: [pingRoleId] },
  })
  console.log(`[StreamAnnounce] match ${match.id} on ${stream.label} by ${interaction.user.tag}`)
  await interaction.editReply({ content: `Posted: ${sent.url}`, components: [] })
}
