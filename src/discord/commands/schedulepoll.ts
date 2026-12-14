import type { ChatInputCommandInteraction } from 'discord.js'
import { handleAvailability } from './availability'

export function handleSchedulePoll(interaction: ChatInputCommandInteraction) {
  return handleAvailability(interaction, true)
}
