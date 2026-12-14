import { discordRank } from '@/utilities/faceitStandings'
import { fetchStageStandings } from '@/utilities/faceitApi'
import { commandTeam, matchDay, perspective, sendEmbeds, teamColor, teamMatches } from '../utils/matchCommands'
import type { Match } from '@/payload-types'
import { ON_BROADCAST_SCHEDULE, relId } from '@/utilities/productionCoverage'
import { withOrgPrefix } from '@/utilities/teamName'
import type { ChatInputCommandInteraction } from 'discord.js'
import { EmbedBuilder } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

export async function handleCastingSheet(interaction: ChatInputCommandInteraction): Promise<void> {
  const teamSlug = interaction.options.getString('team-name', false)

  try {
    await interaction.deferReply()

    const payload = await getPayload({ config: configPromise })

    const day = matchDay()
    const requested = teamSlug ? await commandTeam(payload, interaction, teamSlug) : null
    if (teamSlug && !requested) return
    const matches = await payload.find({
      collection: 'matches',
      where: { and: [
        ...day.where,
        ...(requested
          ? [teamMatches(requested.id), { status: { not_equals: 'cancelled' } }]
          : ON_BROADCAST_SCHEDULE),
      ] },
      sort: 'date', depth: 2, pagination: false,
    })
    if (!matches.docs.length) {
      await interaction.editReply({ content: requested
        ? `No match found for **${requested.name}** today.`
        : 'No upcoming broadcasts on today’s production schedule. Use `/casting-sheet team-name:` to look up a specific team.' })
      return
    }

    const embeds: EmbedBuilder[] = []
    for (const matchData of matches.docs as Match[]) {
      const { team, opponent: opponentName, reverse } = perspective(matchData, requested?.id)
      if (!team) continue

      const embed = new EmbedBuilder()
        .setTitle(`${team.discordEmoji || ''} ${team.name} vs ${opponentName} - Casting Sheet`.trim())
        .setColor(teamColor(team.brandingPrimary, 0x00d4aa))

      // --- Field 1: Our team roster ---
      const rosterLines: string[] = []
      if (team.roster?.length) {
        for (const player of team.roster) {
          const person = player.person
          if (!person || typeof person !== 'object') continue

          const name = person.name || 'Unknown'
          const role =
            player.role === 'tank'
              ? 'Tank'
              : player.role === 'dps'
                ? 'DPS'
                : player.role === 'support'
                  ? 'Support'
                  : player.role || ''
          const parts: string[] = [`**${name}** - ${role}`]

          if (person.pronouns) {
            parts.push(`Pronouns: ${person.pronouns}`)
          }
          if (person.pronunciation) {
            parts.push(`Say: "${person.pronunciation}"`)
          }

          rosterLines.push(parts.join('\n'))
        }
      }

      embed.addFields({
        name: withOrgPrefix(team.name),
        value: rosterLines.length ? rosterLines.join('\n\n').slice(0, 1024) : 'No roster found',
        inline: false,
      })

      // --- Field 2: Our team FaceIt record ---
      let ourSeason: any = null
      if (team.faceitEnabled) {
        try {
          const linked = relId(matchData.faceitSeasonId)
          const seasons = await payload.find({
            collection: 'faceit-seasons',
            where: {
              team: { equals: team.id },
              ...(linked && !reverse
                ? { id: { equals: linked } }
                : matchData.isPlayoff ? { inPlayoffs: { equals: true } } : { isActive: { equals: true } }),
            },
            sort: '-createdAt', limit: 1,
            depth: 1,
          })

          if (seasons.docs.length) {
            ourSeason = seasons.docs[0] as any
            const standings = ourSeason.standings || {}
            const wins = standings.wins || 0
            const losses = standings.losses || 0

            const lines: string[] = []
            if (matchData.isPlayoff && ourSeason.playoffStandings) {
              const { wins, losses } = ourSeason.playoffStandings
              lines.push(`Playoffs **${wins ?? 0}-${losses ?? 0}**`)
            }
            lines.push(`Record: **${wins}-${losses}**`)
            lines.push('Rank: ' + discordRank(standings))

            embed.addFields({
              name: `${withOrgPrefix(team.name)} FaceIt`,
              value: lines.join('\n'),
              inline: false,
            })
          }
        } catch {
          // Don't fail the whole command if FaceIt fetch fails
        }
      }

      // --- Field 3: Opponent players (from FaceIt API) ---
      // --- Field 4: Opponent FaceIt record (from standings API) ---
      let opponentTeamId: string | null = null
      let opponentWins: number | null = null
      let opponentLosses: number | null = null
      let opponentRank: string | null = null

      if (ourSeason?.stageId || ourSeason?.faceitLeague?.stageId) {
        try {
          const stageId = ourSeason.stageId
          const league = ourSeason.faceitLeague
          const resolvedStageId =
            typeof league === 'object' && league?.stageId ? league.stageId : stageId

          if (resolvedStageId) {
            const standingsArray = await fetchStageStandings(resolvedStageId, 5000)
            const opponentEntry = standingsArray.find((entry: any) => {
              const entryName = (entry.name || '').toLowerCase()
              return entryName === opponentName.toLowerCase()
            })

            if (opponentEntry) {
              opponentWins = opponentEntry.won ?? null
              opponentLosses = opponentEntry.lost ?? null
              opponentTeamId = opponentEntry.premade_team_id || null
              opponentRank = discordRank({
                currentRank: opponentEntry.rank_start, rankEnd: opponentEntry.rank_end,
                matchesPlayed: opponentEntry.matches, wins: opponentEntry.won, losses: opponentEntry.lost,
              })
            }
          }
        } catch {
          // Standings fetch failed
        }
      }

      // Get opponent players from FaceIt match data (exact 5-player roster)
      const faceitMatchId = matchData.faceitMatchId
      if (faceitMatchId && process.env.FACEIT_API_KEY) {
        try {
          const matchUrl = `https://open.faceit.com/data/v4/matches/${faceitMatchId}`
          const matchRes = await fetch(matchUrl, {
            signal: AbortSignal.timeout(5000),
            headers: {
              Authorization: `Bearer ${process.env.FACEIT_API_KEY}`,
            },
          })

          if (matchRes.ok) {
            const faceitMatch = (await matchRes.json()) as any
            const faction1 = faceitMatch?.teams?.faction1
            const faction2 = faceitMatch?.teams?.faction2

            // Find opponent faction by matching opponentTeamId or by excluding our team
            let opponentFaction = null
            if (opponentTeamId) {
              if (faction1?.team_id === opponentTeamId) opponentFaction = faction1
              else if (faction2?.team_id === opponentTeamId) opponentFaction = faction2
            }
            if (!opponentFaction) {
              const ourFaceitTeamId = ourSeason?.faceitTeamId
              if (ourFaceitTeamId && faction1?.team_id === ourFaceitTeamId) opponentFaction = faction2
              if (ourFaceitTeamId && faction2?.team_id === ourFaceitTeamId) opponentFaction = faction1
            }

            const roster = opponentFaction?.roster || []
            if (Array.isArray(roster) && roster.length > 0) {
              const playerNames = roster.map((p: any) => p.nickname || 'Unknown')
              embed.addFields({
                name: opponentName,
                value: playerNames.join('\n').slice(0, 1024),
                inline: false,
              })
            } else {
              embed.addFields({
                name: opponentName,
                value: 'No player data available',
                inline: false,
              })
            }
          } else {
            embed.addFields({
              name: opponentName,
              value: 'Could not fetch player data from FaceIt',
              inline: false,
            })
          }
        } catch {
          embed.addFields({
            name: opponentName,
            value: 'Could not fetch player data from FaceIt',
            inline: false,
          })
        }
      } else {
        embed.addFields({
          name: opponentName,
          value: faceitMatchId ? 'FaceIt API key not configured' : 'No FaceIt match data available',
          inline: false,
        })
      }

      // Opponent FaceIt record with rank
      if (opponentWins !== null && opponentLosses !== null) {
        const lines: string[] = [`Record: **${opponentWins}-${opponentLosses}**`]
        if (opponentRank) lines.push("Rank: " + opponentRank)
        embed.addFields({
          name: `${opponentName} FaceIt`,
          value: lines.join('\n'),
          inline: false,
        })
      } else {
        embed.addFields({
          name: `${opponentName} FaceIt`,
          value: 'No standings data available',
          inline: false,
        })
      }

      embeds.push(embed)
    }

    if (embeds.length === 0) {
      await interaction.editReply({ content: 'Could not build casting sheet - no valid team data found.' })
      return
    }

    await sendEmbeds(interaction, embeds)
  } catch (error) {
    console.error('Error handling casting-sheet command:', error)
    if (interaction.deferred) {
      await interaction.editReply({ content: 'An error occurred while building the casting sheet.' })
    } else {
      await interaction.reply({
        content: 'An error occurred while building the casting sheet.',
        ephemeral: true,
      })
    }
  }
}
