import { PRIMARY_ONLY_COMMANDS } from '../commands/register'
import type { Interaction, ChatInputCommandInteraction, ButtonInteraction } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { logError } from '@/utilities/errorLogger'
import { getDiscordClient } from '../bot'
import { handleTeamInfo } from '../commands/team-info'
import { handleTeamMatches } from '../commands/team-matches'
import { handleTeamHistory } from '../commands/team-history'
import { handleTeamFaceit } from '../commands/team-faceit'
import { handleSchedulePoll } from '../commands/schedulepoll'
import { handleThreadKeepAlive } from '../commands/tka'
import { handleCalendar } from '../commands/calendar'
import { handleMatchesToday } from '../commands/matches-today'
import { handleCastingSheet } from '../commands/casting-sheet'
import { handleMatchesPost } from '../commands/matches-post'
import { handleDailyResults } from '../commands/daily-results'
import { handleAvailability } from '../commands/availability'
import { handlePugQueue } from '../commands/pug/queue'
import { handlePugLeave } from '../commands/pug/leave'
import { handlePugStatus } from '../commands/pug/status'
import { handlePugLeaderboard } from '../commands/pug/leaderboard'
import { handlePugReport } from '../commands/pug/report'
import { handleTeamAutocomplete } from '../utils/autocomplete'
import {
  handlePollClose,
  handlePollResults,
  handlePollExport,
  handlePollSummary,
  handlePollMissing,
  togglePollNotifications,
  handleShowMore,
  startPollNotificationPolling,
} from './poll-handlers'

// Reachable from both payload.config.ts and the /api/discord/init route - guard against
// attaching the interactionCreate listener (and starting poll notification polling) twice.
let handlersAttached = false

/** Undo the attached-guard so a fresh setupInteractionHandlers() call after a bot restart
 * (see shutdownDiscordBot in ../bot) actually re-attaches instead of silently no-oping. */
export function resetInteractionHandlers(): void {
  handlersAttached = false
}

export function setupInteractionHandlers(): void {
  const client = getDiscordClient()
  if (!client) return
  if (handlersAttached) return
  handlersAttached = true

  // Start the poll notification polling when handlers are set up
  startPollNotificationPolling()

  client.on('interactionCreate', async (interaction: Interaction) => {
    // Diagnostic: how old is the interaction when WE first see it? Discord's ACK
    // deadline is 3s from creation - if `ageMs` is already large here, the delay is
    // upstream (gateway delivery / ws read backlog), not in our handlers. Chasing
    // intermittent 10062 Unknown-interaction failures (2026-06-12).
    const ageMs = Date.now() - interaction.createdTimestamp
    const label = interaction.isChatInputCommand()
      ? `/${interaction.commandName}`
      : interaction.isAutocomplete()
        ? `autocomplete:${interaction.commandName}`
        : interaction.isButton()
          ? `button:${interaction.customId}`
          : interaction.type
    if (ageMs > 1000) {
      console.warn(`[Interactions] ${label} arrived ${ageMs}ms old - gateway/event-loop lag`)
    }
    if (interaction.isChatInputCommand()) {
      console.log(`[Interactions] ${label} age=${ageMs}ms`)
    }
    try {
      if (interaction.isChatInputCommand()) {
        await handleChatCommand(interaction)
      } else if (interaction.isAutocomplete()) {
        await handleAutocomplete(interaction)
      } else if (interaction.isButton()) {
        await handleButton(interaction)
      } else if (interaction.isStringSelectMenu() && interaction.customId.startsWith('stream_announce_pick:')) {
        const { handleStreamAnnouncePick } = await import('./streamAnnounce')
        await handleStreamAnnouncePick(interaction)
      }
    } catch (error) {
      console.error('Error handling interaction:', error)
      // Acknowledge before logging, even when Payload itself is down.
      if (interaction.isRepliable()) {
        const content = 'Could not complete this request. Please try again.'
        if (interaction.deferred && !interaction.replied && interaction.isChatInputCommand()) {
          await interaction.editReply({ content, components: [] }).catch(() => {})
        } else if (interaction.deferred || interaction.replied) {
          await interaction.followUp({ content, ephemeral: true }).catch(() => {})
        } else {
          await interaction.reply({ content, ephemeral: true }).catch(() => {})
        }
      }

      try {
        const payload = await getPayload({ config: configPromise })
        const commandInfo = interaction.isChatInputCommand() ? `/${interaction.commandName}` : interaction.isButton() ? `button:${(interaction as ButtonInteraction).customId}` : 'unknown'
        await logError(payload, {
          errorType: 'backend',
          message: `Discord interaction error: ${commandInfo} - ${error instanceof Error ? error.message : String(error)}`,
          stack: error instanceof Error ? error.stack : undefined,
          severity: 'high',
        })
      } catch {}
    }
  })
}

async function handleChatCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const { commandName } = interaction

  if (PRIMARY_ONLY_COMMANDS.includes(commandName) && interaction.guildId !== process.env.DISCORD_GUILD_ID) {
    await interaction.reply({ content: 'Use this command in the main ELMT server.', ephemeral: true })
    return
  }
  if (commandName === 'team') {
    const subcommand = interaction.options.getSubcommand()

    switch (subcommand) {
      case 'info':
        await handleTeamInfo(interaction)
        break
      case 'matches':
        await handleTeamMatches(interaction)
        break
      case 'history':
        await handleTeamHistory(interaction)
        break
      case 'faceit':
        await handleTeamFaceit(interaction)
        break
      default:
        await interaction.reply({
          content: '❌ Unknown subcommand',
          ephemeral: true,
        })
    }
  } else if (commandName === 'schedulepoll') {
    await handleSchedulePoll(interaction)
  } else if (commandName === 'tka') {
    await handleThreadKeepAlive(interaction)
  } else if (commandName === 'calendar') {
    await handleCalendar(interaction)
  } else if (commandName === 'matches') {
    await handleMatchesToday(interaction)
  } else if (commandName === 'casting-sheet') {
    await handleCastingSheet(interaction)
  } else if (commandName === 'matches-post') {
    await handleMatchesPost(interaction)
  } else if (commandName === 'daily-results') {
    await handleDailyResults(interaction)
  } else if (commandName === 'availability') {
    await handleAvailability(interaction)
  } else if (commandName === 'pug') {
    const subcommand = interaction.options.getSubcommand()
    switch (subcommand) {
      case 'queue':
        await handlePugQueue(interaction)
        break
      case 'leave':
        await handlePugLeave(interaction)
        break
      case 'status':
        await handlePugStatus(interaction)
        break
      case 'leaderboard':
        await handlePugLeaderboard(interaction)
        break
      case 'report':
        await handlePugReport(interaction)
        break
      default:
        await interaction.reply({ content: '❌ Unknown /pug subcommand', ephemeral: true })
    }
  } else {
    await interaction.reply({ content: 'This command is no longer available. Refresh Discord to see the current commands.', ephemeral: true })
  }
}

async function handleAutocomplete(interaction: any): Promise<void> {
  const { commandName } = interaction

  if (commandName === 'team' || commandName === 'casting-sheet') {
    await handleTeamAutocomplete(interaction)
  } else {
    await interaction.respond([])
  }
}

async function handleButton(interaction: ButtonInteraction): Promise<void> {
  const { customId } = interaction

  switch (customId) {
    case 'poll_close':
      await handlePollClose(interaction)
      break
    case 'poll_results':
      await handlePollResults(interaction)
      break
    case 'poll_export':
      await handlePollExport(interaction)
      break
    case 'poll_summary':
      await handlePollSummary(interaction)
      break
    case 'poll_missing':
      await handlePollMissing(interaction)
      break
    case 'poll_notify_toggle':
      await togglePollNotifications(interaction)
      break
    default:
      if (customId.startsWith('show_more_results_') || customId.startsWith('show_more_export_')) {
        await handleShowMore(interaction)
      } else if (customId.startsWith('stream_announce:')) {
        const { handleStreamAnnounceButton } = await import('./streamAnnounce')
        await handleStreamAnnounceButton(interaction)
      }
  }
}
