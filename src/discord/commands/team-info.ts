import { commandTeam, teamProfileUrl } from '../utils/matchCommands'
import type { ChatInputCommandInteraction } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { buildEnhancedTeamEmbed } from '../utils/embeds'

export async function handleTeamInfo(interaction: ChatInputCommandInteraction): Promise<void> {
  const teamSlug = interaction.options.getString('team-name', true)

  try {
    await interaction.deferReply()

    const payload = await getPayload({ config: configPromise })
    const team = await commandTeam(payload, interaction, teamSlug)
    if (!team) return

    // Build embed with improved formatting
    const embed = await buildEnhancedTeamEmbed(team, payload)

    await interaction.editReply({
      content: team.slug ? `[View full profile on website ›](${teamProfileUrl(team.slug)})` : undefined,
      embeds: [embed],
    })
  } catch (error) {
    console.error('Error handling team info command:', error)
    if (interaction.deferred) {
      await interaction.editReply({
        content: '❌ An error occurred while fetching team information.',
      })
    } else {
      await interaction.reply({
        content: '❌ An error occurred while fetching team information.',
        ephemeral: true,
      })
    }
  }
}
