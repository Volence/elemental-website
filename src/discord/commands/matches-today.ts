import type { ChatInputCommandInteraction } from 'discord.js'
import { byDivision, matchDay, pages, sendEmbeds, displaySides } from '../utils/matchCommands'
import { EmbedBuilder } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

export async function handleMatchesToday(interaction: ChatInputCommandInteraction): Promise<void> {
  try {
    await interaction.deferReply()

    const payload = await getPayload({ config: configPromise })

    const day = matchDay()
    const matches = await payload.find({
      collection: 'matches',
      where: { and: [...day.where, { status: { not_equals: 'cancelled' } }] },
      pagination: false, sort: 'date', depth: 1,
    })

    const embed = new EmbedBuilder()
      .setTitle(`📅 Today's Matches`)
      .setColor(0x00d4aa)
      .setFooter({ text: day.start.toLocaleDateString('en-US', {
        timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
      }) })

    if (!matches.docs.length) {
      embed.setDescription('No matches scheduled for today.')
      await interaction.editReply({ embeds: [embed] })
      return
    }

    const sections: string[] = []
    for (const [division, divMatches] of byDivision(matches.docs)) {
      const matchLines: string[] = []

      for (const match of divMatches) {
        const matchDate = new Date(match.date)
        const timeStr = `<t:${Math.floor(matchDate.getTime() / 1000)}:t>`

        const { team1Name, team2Name } = displaySides(match)

        // Status indicator + score for completed matches
        const isComplete = match.status === 'complete'
        const statusIcon = isComplete ? '✅' : '⏳'
        
        // Add score for completed matches
        let scoreStr = ''
        if (isComplete && match.score) {
          const eScore = (match.score as any).elmtScore
          const oScore = (match.score as any).opponentScore
          if (eScore != null && oScore != null) {
            const isLegacy = (eScore === 1 && oScore === 0) || (eScore === 0 && oScore === 1)
            if (isLegacy) {
              scoreStr = eScore > oScore ? ' **W**' : ' **L**'
            } else {
              scoreStr = ` **(${eScore}-${oScore})**`
            }
          }
        }

        // Build match line
        const playoffTag = (match as any).isPlayoff ? ' `PLAYOFF`' : ''
        let line = `${statusIcon} **${team1Name}** vs **${team2Name}**${scoreStr}${playoffTag} • ${timeStr}`

        // Add lobby link
        if (match.faceitLobby && !isComplete) {
          line += `\n└ [View Lobby](${match.faceitLobby})`
        }

        matchLines.push(line)
      }

      // Division header with emoji
      const divEmoji = division === 'Masters' ? '👑' : division === 'Expert' ? '⭐' : division === 'Advanced' ? '🔷' : division === 'Intermediate' ? '🔹' : division === 'Open' ? '🟢' : '📋'
      const heading = `${divEmoji} **${division}** (${divMatches.length})\n`
      for (const page of pages(matchLines, 4096 - heading.length)) sections.push(heading + page)
    }

    const descriptions = pages(sections, 4096, '\n\n───\n\n')

    // Add match count
    const scheduledCount = matches.docs.filter(m => m.status === 'scheduled').length
    const completedCount = matches.docs.filter(m => m.status === 'complete').length
    
    if (completedCount > 0) {
      embed.addFields({
        name: 'Summary',
        value: `${scheduledCount} upcoming • ${completedCount} completed`,
        inline: true,
      })
    } else {
      embed.addFields({
        name: 'Total Matches',
        value: `${matches.docs.length}`,
        inline: true,
      })
    }

    await sendEmbeds(interaction, descriptions.map(text => new EmbedBuilder(embed.toJSON()).setDescription(text)))
  } catch (error) {
    console.error('Error handling matches today command:', error)
    if (interaction.deferred) {
      await interaction.editReply({
        content: '❌ An error occurred while fetching today\'s matches.',
      })
    } else {
      await interaction.reply({
        content: '❌ An error occurred while fetching today\'s matches.',
        ephemeral: true,
      })
    }
  }
}
