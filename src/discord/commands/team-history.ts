import { commandTeam, teamColor, perspective, teamMatches, pages, sendEmbeds } from '../utils/matchCommands'
import type { ChatInputCommandInteraction } from 'discord.js'
import { EmbedBuilder } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

export async function handleTeamHistory(interaction: ChatInputCommandInteraction): Promise<void> {
  const teamSlug = interaction.options.getString('team-name', true)
  const seasonFilter = interaction.options.getString('season')?.trim() // Optional season filter

  try {
    await interaction.deferReply()

    const payload = await getPayload({ config: configPromise })
    const team = await commandTeam(payload, interaction, teamSlug)
    if (!team) return

    // Determine the season to show
    let targetSeason: string | null = null
    if (seasonFilter?.toLowerCase() === 'all') {
      // Show all seasons - no filter
      targetSeason = null
    } else if (seasonFilter) {
      // User specified a season
      targetSeason = seasonFilter
    } else {
      // Default: current season from team's FaceIt league
      const league = team.currentFaceitLeague as any
      if (league?.name) {
        targetSeason = league.name
      }
    }

    // Build query for past matches
    const now = new Date()
    const whereConditions: any[] = [
      teamMatches(team.id),
      { date: { less_than: now.toISOString() } },
      { status: { equals: 'complete' } },
    ]

    // Add season filter if specified
    if (targetSeason) {
      whereConditions.push({ season: { equals: targetSeason } })
    }

    const matches = await payload.find({
      collection: 'matches',
      where: { and: whereConditions },
      limit: 15,
      sort: '-date', // Most recent first
      depth: 1,
    })

    // Determine display title
    const seasonLabel = targetSeason?.slice(0, 150) || 'All Seasons'

    const embed = new EmbedBuilder()
      .setTitle(`Match History • ${team.name}`)
      .setColor(teamColor(team.brandingPrimary, 0x2ecc71))

    // Add team logo
    if (team.logo) {
      const logo: any = team.logo
      const logoUrl = typeof logo === 'string' ? logo : logo.url
      if (logoUrl) {
        embed.setThumbnail(getAbsoluteUrl(logoUrl))
      }
    }

    if (!matches.docs.length) {
      embed.setDescription(`**Season:** ${seasonLabel}\n\nNo match history available.`)
    } else {
      // Calculate W/L record
      let wins = 0
      let losses = 0
      let draws = 0

      const matchLines: string[] = []

      for (const match of matches.docs) {
        const matchDate = new Date(match.date)
        const dateStr = `<t:${Math.floor(matchDate.getTime() / 1000)}:d>`

        // Get opponent name
        const { opponent: opponentName, us: teamScore, them: opponentScore, reverse } = perspective(match, team.id)

        let result = '⬜ Played'
        if (teamScore != null && opponentScore != null) {
          const legacy = teamScore + opponentScore === 1
          if (teamScore === opponentScore) {
            draws++
            result = '➖ **Draw**'
          } else if (teamScore > opponentScore) {
            wins++
            result = '✅ **Won**'
          } else {
            losses++
            result = '❌ **Lost**'
          }
          if (!legacy) result += ` (${teamScore}-${opponentScore})`
        } else {
          // Only explicit legacy result markers count. Names like Winter are not wins.
          const marker = match.title?.match(/\(([wl])\)/i)?.[1].toLowerCase()
          if (marker) {
            if ((marker === 'w') !== reverse) { wins++; result = '✅ **Won**' }
            else { losses++; result = '❌ **Lost**' }
          }
        }
        let matchLine = `${result} vs ${opponentName} • ${dateStr}`

        // Add links if available
        const links: string[] = []
        if (match.faceitLobby) {
          links.push(`[Lobby](${match.faceitLobby})`)
        }
        if (match.vod) {
          links.push(`[VOD](${match.vod})`)
        }
        if (links.length) {
          matchLine += `\n${links.join(' • ')}`
        }

        matchLines.push(matchLine)
      }

      // Build description
      const header = `**Season:** ${seasonLabel}\n**Record${matches.totalDocs > matches.docs.length ? ` (last ${matches.docs.length})` : ''}:** ${wins}W - ${losses}L - ${draws}D`
      
      // Add hint about season options
      let footer = ''
      if (targetSeason) {
        footer = '\n\n_Use `/team history` with season "all" to see all seasons_'
      }
      
      const descriptions = pages(matchLines, 4096 - header.length - footer.length - 2)
      if (descriptions.length > 1) {
        return sendEmbeds(interaction, descriptions.map(text =>
          new EmbedBuilder(embed.toJSON()).setDescription(`${header}\n\n${text}${footer}`)))
      }
      embed.setDescription(`${header}\n\n${descriptions[0]}${footer}`)
    }

    // Also fetch available seasons for this team to list in footer
    const seasonQuery = await payload.find({
      collection: 'matches',
      where: {
        and: [
          teamMatches(team.id),
          { status: { equals: 'complete' } },
          { season: { exists: true } },
        ],
      },
      pagination: false,
      select: { season: true },
      depth: 0,
    })

    // Get unique seasons
    const allSeasons = [...new Set(
      seasonQuery.docs
        .map(m => m.season)
        .filter((s): s is string => !!s && s.trim() !== '')
    )]
    
    if (allSeasons.length > 1) {
      embed.setFooter({ text: `Available seasons: ${allSeasons.join(', ')}`.slice(0, 1400) })
    }

    await interaction.editReply({ embeds: [embed] })
  } catch (error) {
    console.error('Error handling team history command:', error)
    if (interaction.deferred) {
      await interaction.editReply({
        content: '❌ An error occurred while fetching match history.',
      })
    } else {
      await interaction.reply({
        content: '❌ An error occurred while fetching match history.',
        ephemeral: true,
      })
    }
  }
}

function getAbsoluteUrl(url: string): string {
  if (url.startsWith('http')) return url
  const baseUrl = 'https://elmt.gg'
  return `${baseUrl}${url}`
}
