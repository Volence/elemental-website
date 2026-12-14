import { EmbedBuilder } from 'discord.js'
import { divisionRank } from '@/utilities/divisions'
import { ensureDiscordClient } from '../bot'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import type { Message, TextChannel } from 'discord.js'
import type { FaceitSeason } from '@/payload-types'
import { withKeyedLock } from '@/utilities/keyedLock'
import { perspective, teamColor, teamMatches } from '../utils/matchCommands'
import { relId } from '@/utilities/productionCoverage'

const REGION_ORDER = ['NA', 'EMEA', 'SA', 'OCE', 'SEA', 'APAC', 'China']

export async function updateFaceitChannel() {
  const channelId = process.env.DISCORD_FACEIT_UPDATES_CHANNEL
  if (!channelId) return 0
  return withKeyedLock('discord-faceit-updates', () => syncMessages(channelId))
}

async function syncMessages(channelId: string) {
  const client = await ensureDiscordClient()
  if (!client?.user) throw new Error('Discord bot is not connected')
  const channel = await client.channels.fetch(channelId)
  if (!channel?.isTextBased()) throw new Error('Cannot access the FACEIT updates channel')
  const textChannel = channel as TextChannel
  const payload = await getPayload({ config: configPromise })
  const teams = await payload.find({ collection: 'teams', pagination: false, depth: 0 })
  const seasons = await payload.find({
    collection: 'faceit-seasons',
    pagination: false,
    depth: 0,
    sort: '-createdAt',
    where: { or: [{ isActive: { equals: true } }, { inPlayoffs: { equals: true } }] },
  })
  const regular = new Map<number, FaceitSeason>()
  const playoffByTeamId = new Map<number, FaceitSeason>()
  for (const season of seasons.docs) {
    const id = relId(season.team)
    if (!id) continue
    if (season.isActive && !regular.has(id)) regular.set(id, season)
    if (season.inPlayoffs && !playoffByTeamId.has(id)) playoffByTeamId.set(id, season)
  }
  const seasonFor = (id: number) => regular.get(id) ?? playoffByTeamId.get(id)
  const sortedTeams = teams.docs
    .filter((t) => t.active && t.faceitEnabled && !t.faceitWithdrawn && seasonFor(t.id))
    .sort(
      (a, b) =>
        REGION_ORDER.indexOf(a.region || 'EMEA') - REGION_ORDER.indexOf(b.region || 'EMEA') ||
        divisionRank(seasonFor(a.id)?.division) - divisionRank(seasonFor(b.id)?.division) ||
        a.name.localeCompare(b.name),
    )

  // Validate all tracked messages before making changes. A timeout or permissions
  // failure does not mean the post disappeared. Never sweep unrelated bot posts.
  const slots: Message[] = []
  const ids = new Set(teams.docs.map((t) => t.discordFaceitUpdateMessageId))
  for (const id of ids) {
    if (!id) continue
    const msg = await textChannel.messages.fetch(id).catch((error) => {
      if (error?.code === 10008) return null
      throw error
    })
    if (!msg || msg.author.id !== client.user.id || msg.content || msg.embeds.length !== 1) continue
    const fields = msg.embeds[0].fields
    if (
      fields.some((f) => f.name === 'Standings') &&
      fields.some((f) => f.name === 'Recent Results')
    )
      slots.push(msg)
  }
  slots.sort((a, b) => a.createdTimestamp - b.createdTimestamp || a.id.localeCompare(b.id))
  const assignments = new Map<number, string>()
  const embeds: EmbedBuilder[] = []
  for (const team of sortedTeams) {
    const teamData = team
    const season = seasonFor(team.id)!
    const standings = season.standings || {}

    // Get this week's completed matches for the team
    const now = new Date()
    const weekAgo = new Date(now)
    weekAgo.setDate(weekAgo.getDate() - 7)

    const recentMatches = await payload.find({
      collection: 'matches',
      where: {
        and: [
          { status: { equals: 'complete' } },
          { date: { greater_than_equal: weekAgo.toISOString() } },
          { date: { less_than_equal: now.toISOString() } },
          teamMatches(team.id),
          { faceitSeasonId: { in: [season.id, playoffByTeamId.get(team.id)?.id ?? season.id] } },
        ],
      },
      limit: 10,
      sort: '-date',
      depth: 1,
    })

    // Build the embed
    const embed = new EmbedBuilder()
      .setTitle(`${teamData.discordEmoji || ''} ${teamData.name}`.trim())
      .setColor(teamColor(team.brandingPrimary, 0x00d4aa))

    // Division and standings
    const divisionLine = `**${season.division || 'Unranked'}** ${teamData.region || ''}`
    const wins = standings.wins || 0
    const losses = standings.losses || 0
    const rank = standings.currentRank
    const total = standings.totalTeams

    const standingsLines: string[] = [divisionLine]
    standingsLines.push(`Record: **${wins}-${losses}**`)
    if (rank && total) standingsLines.push(`Rank: **#${rank}** of ${total}`)
    if (standings.points != null) standingsLines.push(`Points: **${standings.points}**`)

    embed.addFields({
      name: 'Standings',
      value: standingsLines.join('\n'),
      inline: false,
    })

    // Playoff info if applicable
    const playoffSeason = playoffByTeamId.get(team.id)
    if (playoffSeason) {
      const pw = playoffSeason.playoffStandings?.wins || 0
      const pl = playoffSeason.playoffStandings?.losses || 0
      const eliminated = playoffSeason.playoffStandings?.eliminated
      const playoffLines: string[] = []
      playoffLines.push(`Record: **${pw}-${pl}**`)
      if (eliminated) playoffLines.push('Eliminated')
      embed.addFields({
        name: 'Playoffs',
        value: playoffLines.join('\n'),
        inline: false,
      })
    }

    // Recent match results with lobby links
    if (recentMatches.docs.length > 0) {
      const resultLines: string[] = []
      for (const m of recentMatches.docs) {
        const match = m
        const { opponent, us: eScore, them: oScore } = perspective(match, team.id)
        const opponentName = opponent.slice(0, 100)
        let scoreStr = 'Pending'
        if (eScore != null && oScore != null) {
          const isLegacy = (eScore === 1 && oScore === 0) || (eScore === 0 && oScore === 1)
          if (isLegacy) {
            scoreStr = eScore > oScore ? '**W**' : '**L**'
          } else {
            scoreStr = `**${eScore}-${oScore}**`
          }
        }
        const matchDate = new Date(match.date)
        const dateStr = `<t:${Math.floor(matchDate.getTime() / 1000)}:d>`

        // Add FaceIt lobby link if available
        const lobbyUrl = match.faceitLobby
        if (lobbyUrl && lobbyUrl.length <= 250) {
          resultLines.push(`${scoreStr} vs ${opponentName} (${dateStr}) [Lobby](${lobbyUrl})`)
        } else {
          resultLines.push(`${scoreStr} vs ${opponentName} (${dateStr})`)
        }
      }
      let value = ''
      for (const line of resultLines) {
        if (value.length + line.length + 1 > 1024) {
          embed.addFields({ name: 'Recent Results', value })
          value = ''
        }
        value += (value ? '\n' : '') + line
      }
      if (value) embed.addFields({ name: 'Recent Results', value })
    } else {
      embed.addFields({
        name: 'Recent Results',
        value: 'No matches this week',
        inline: false,
      })
    }

    // Last synced timestamp
    if (season.lastSynced) {
      embed.setFooter({ text: 'Last updated' })
      embed.setTimestamp(new Date(season.lastSynced))
    }

    embeds.push(embed)
  }

  // Discord cannot move posts. Edit the oldest tracked slot first and only
  // append when the number of teams grows. Save all reassigned IDs together.
  const created: Message[] = []
  try {
    for (const [i, embed] of embeds.entries()) {
      const slot = slots[i]
      const message = slot
        ? await slot.edit({ embeds: [embed] })
        : await textChannel.send({ embeds: [embed] })
      if (!slot) created.push(message)
      assignments.set(sortedTeams[i].id, message.id)
    }
    for (const extra of slots.slice(embeds.length)) await extra.delete()
    const changes = teams.docs.filter(
      (t) => (t.discordFaceitUpdateMessageId || null) !== (assignments.get(t.id) ?? null),
    )
    if (changes.length) {
      const transactionID = await payload.db.beginTransaction()
      if (transactionID == null) throw new Error('Could not save FACEIT message IDs')
      try {
        for (const team of changes) {
          await payload.update({
            collection: 'teams',
            id: team.id,
            depth: 0,
            req: { transactionID },
            data: { discordFaceitUpdateMessageId: assignments.get(team.id) ?? null },
            context: { skipDiscordUpdate: true },
          })
        }
        await payload.db.commitTransaction(transactionID)
      } catch (error) {
        await payload.db.rollbackTransaction(transactionID)
        throw error
      }
    }
  } catch (error) {
    await Promise.allSettled(created.map((message) => message.delete()))
    throw error
  }
  return embeds.length
}
