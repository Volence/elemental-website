import { commandTeam, teamColor, perspective, teamMatches, pages, sendEmbeds } from '../utils/matchCommands'
import type { ChatInputCommandInteraction } from 'discord.js'
import { EmbedBuilder } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

export async function handleTeamMatches(interaction: ChatInputCommandInteraction): Promise<void> {
  const teamSlug = interaction.options.getString('team-name', true)

  try {
    await interaction.deferReply()

    const payload = await getPayload({ config: configPromise })
    const team = await commandTeam(payload, interaction, teamSlug)
    if (!team) return

    // Include internal fixtures from either side.
    const now = new Date()
    const matches = await payload.find({
      collection: 'matches',
      where: {
        and: [
          teamMatches(team.id),
          { date: { greater_than_equal: now.toISOString() } },
          { status: { equals: 'scheduled' } },
          { isTournamentSlot: { not_equals: true } },
        ],
      },
      limit: 10,
      sort: 'date',
      depth: 1,
    })

    const embed = new EmbedBuilder()
      .setTitle(`Upcoming Matches • ${team.name}`)
      .setColor(teamColor(team.brandingPrimary, 0x3498db))

    // Add team logo
    if (team.logo) {
      const logo: any = team.logo
      const logoUrl = typeof logo === 'string' ? logo : logo.url
      if (logoUrl) {
        embed.setThumbnail(getAbsoluteUrl(logoUrl))
      }
    }

    if (!matches.docs.length) {
      embed.setDescription('No upcoming matches scheduled.')
    } else {
      // Format matches
      const matchLines: string[] = []

      for (const match of matches.docs) {
        const matchDate = new Date(match.date)
        const dateStr = `<t:${Math.floor(matchDate.getTime() / 1000)}:F>`

        // Get opponent name
        const opponentName = perspective(match, team.id).opponent

        // Match league/division + playoff tag
        const leagueInfo = match.league ? ` • ${match.league}` : ''
        const playoffTag = (match as any).isPlayoff ? ' `PLAYOFF`' : ''

        // Build match line
        let matchLine = `**vs ${opponentName}**${leagueInfo}${playoffTag}\n${dateStr}`
        
        // Add lobby link if available
        if (match.faceitLobby) {
          matchLine += `\n[View Lobby](${match.faceitLobby})`
        }

        matchLines.push(matchLine)
      }

      const descriptions = pages(matchLines, 4096)
      if (descriptions.length > 1) {
        return sendEmbeds(interaction, descriptions.map(text => new EmbedBuilder(embed.toJSON()).setDescription(text)))
      }
      embed.setDescription(descriptions[0])
    }

    await interaction.editReply({ embeds: [embed] })
  } catch (error) {
    console.error('Error handling team matches command:', error)
    if (interaction.deferred) {
      await interaction.editReply({
        content: '❌ An error occurred while fetching match information.',
      })
    } else {
      await interaction.reply({
        content: '❌ An error occurred while fetching match information.',
        ephemeral: true,
      })
    }
  }
}

function getAbsoluteUrl(url: string): string {
  if (url.startsWith('http')) return url
  // TEMPORARY: Hardcoded for testing Discord logo display
  const baseUrl = 'https://elmt.gg'
  return `${baseUrl}${url}`
}
