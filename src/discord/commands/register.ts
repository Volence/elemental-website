import { matchRegionOptions } from '@/utilities/matchSearch'
import { REST, Routes } from 'discord.js'
import { PUG_REGIONS } from '@/pug/types'
import { SlashCommandBuilder } from '@discordjs/builders'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

/** Commands that only make sense on the primary hub and are NOT registered to region servers. */
export const PRIMARY_ONLY_COMMANDS = ['pug', 'calendar']

/** The region-server command set: the full set minus the primary-only commands. */
export function regionCommandSet<T extends { name: string }>(fullCommands: T[]): T[] {
  return fullCommands.filter((c) => !PRIMARY_ONLY_COMMANDS.includes(c.name))
}

// Define all slash commands here
export function buildCommands() {
  return [
    // Team info command
    new SlashCommandBuilder()
      .setName('team')
      .setDescription('Get information about a team')
      .addSubcommand((subcommand) =>
        subcommand
          .setName('info')
          .setDescription('Show team roster, roles, and region')
          .addStringOption((option) =>
            option
              .setName('team-name')
              .setDescription('Name of the team')
              .setRequired(true)
              .setAutocomplete(true),
          ),
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName('matches')
          .setDescription('Show upcoming matches for a team')
          .addStringOption((option) =>
            option
              .setName('team-name')
              .setDescription('Name of the team')
              .setRequired(true)
              .setAutocomplete(true),
          ),
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName('history')
          .setDescription('Show match history for a team')
          .addStringOption((option) =>
            option
              .setName('team-name')
              .setDescription('Name of the team')
              .setRequired(true)
              .setAutocomplete(true),
          )
          .addStringOption((option) =>
            option
              .setName('season')
              .setMaxLength(150)
              .setDescription('Season to show (default: current season, use "all" for all seasons)')
              .setRequired(false),
          ),
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName('faceit')
          .setDescription('Show FaceIt competitive stats')
          .addStringOption((option) =>
            option
              .setName('team-name')
              .setDescription('Name of the team')
              .setRequired(true)
              .setAutocomplete(true),
          ),
      ),

    // Schedule poll command - links to the schedule builder page
    new SlashCommandBuilder()
      .setName('schedulepoll')
      .setDescription('Share your team’s availability link in its availability thread'),

    // Thread Keep-Alive command
    new SlashCommandBuilder()
      .setName('tka')
      .setDescription('Keep forum thread active (auto-unarchive)')
      .addStringOption((option) =>
        option
          .setName('action')
          .setDescription('Action to take')
          .setRequired(false)
          .addChoices(
            { name: 'Toggle (add or remove)', value: 'toggle' },
            { name: 'Add to watch list', value: 'add' },
            { name: 'Remove from watch list', value: 'remove' },
            { name: 'Check status', value: 'status' },
          ),
      ),

    // Calendar command - show upcoming competitive events
    new SlashCommandBuilder()
      .setName('calendar')
      .setDescription('View upcoming competitive events (FACEIT, OWCS, Community, etc.)')
      .addStringOption((option) =>
        option
          .setName('type')
          .setDescription('Filter by event type')
          .setRequired(false)
          .addChoices(
            { name: 'All Events', value: 'all' },
            { name: 'Competitive (FaceIt + OWCS)', value: 'competitive' },
            { name: 'Broadcast Schedule', value: 'broadcasts' },
            { name: 'Seminars', value: 'seminars' },
            { name: 'Internal Events', value: 'internal' },
            { name: 'Community Events', value: 'community' },
          ),
      ),

    // Matches today command
    new SlashCommandBuilder()
      .setName('matches')
      .setDescription('View today\'s scheduled matches across all teams'),

    // Casting sheet command (casting prep for today's match)
    new SlashCommandBuilder()
      .setName('casting-sheet')
      .setDescription('Get casting prep sheet for today\'s match (auto-detects casted matches)')
      .addStringOption((option) =>
        option
          .setName('team-name')
          .setDescription('Team name (optional - auto-detects casted matches if omitted)')
          .setRequired(false)
          .setAutocomplete(true),
      ),

    // Matches post formatter for social media
    new SlashCommandBuilder()
      .setName('matches-post')
      .setDescription('Format today\'s matches for social media (copy-paste ready)')
      .addStringOption((option) =>
        option
          .setName('region')
          .setDescription('Region to show matches for')
          .setRequired(true)
          .addChoices(...matchRegionOptions.map(({ label, value }) => ({ name: label, value }))),
      ),

    // Daily results command (sync + format results)
    new SlashCommandBuilder()
      .setName('daily-results')
      .setDescription('Sync FaceIt scores and format today\'s match results')
      .addStringOption((option) =>
        option
          .setName('region')
          .setDescription('Region to show results for')
          .setRequired(true)
          .addChoices(...matchRegionOptions.map(({ label, value }) => ({ name: label, value }))),
      ),

    // Availability calendar command
    new SlashCommandBuilder()
      .setName('availability')
      .setDescription('Show your team’s open availability calendar in its availability thread'),

    // PUG (Pick-Up Game) commands
    new SlashCommandBuilder()
      .setName('pug')
      .setDescription('PUG (Pick-Up Game) commands')
      .addSubcommand((sub) =>
        sub
          .setName('queue')
          .setDescription('Queue for an open-tier PUG lobby')
          .addStringOption((opt) =>
            opt
              .setName('region')
              .setDescription('Which region to queue in')
              .setRequired(true)
              .addChoices(...PUG_REGIONS.map((r) => ({ name: r.label, value: r.value }))),
          ),
      )
      .addSubcommand((sub) =>
        sub.setName('leave').setDescription('Leave your current PUG lobby'),
      )
      .addSubcommand((sub) =>
        sub.setName('status').setDescription('Show your current PUG queue or match status'),
      )
      .addSubcommand((sub) =>
        sub
          .setName('leaderboard')
          .setDescription('Show the PUG leaderboard (top 10)')
          .addStringOption((opt) =>
            opt
              .setName('tier')
              .setDescription('Which tier to show (default: open)')
              .setRequired(false)
              .addChoices(
                { name: 'Open', value: 'open' },
                { name: 'Invite', value: 'invite' },
              ),
          )
          .addStringOption((opt) =>
            opt
              .setName('region')
              .setDescription('Which region to show (default: NA)')
              .setRequired(false)
              .addChoices(...PUG_REGIONS.map((r) => ({ name: r.label, value: r.value }))),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('report')
          .setDescription('Report your match result (captains only)')
          .addStringOption((opt) =>
            opt
              .setName('result')
              .setDescription('Did your team win, lose, or draw?')
              .setRequired(true)
              .addChoices(
                { name: 'Win', value: 'win' },
                { name: 'Loss', value: 'loss' },
                { name: 'Draw', value: 'draw' },
              ),
          ),
      ),
  ].map((command) => command.toJSON())
}

export interface GuildRegisterResult {
  guildId: string
  ok: boolean
  error?: string
}

/**
 * Register a command set to a single guild. `which` selects the full set (primary)
 * or the region set (primary-only commands removed). Never throws - returns a result.
 */
export async function registerCommandsForGuild(
  guildId: string,
  which: 'primary' | 'region',
): Promise<GuildRegisterResult> {
  const token = process.env.DISCORD_BOT_TOKEN
  const clientId = process.env.DISCORD_CLIENT_ID
  if (!token || !clientId) {
    return { guildId, ok: false, error: 'DISCORD_BOT_TOKEN/DISCORD_CLIENT_ID not configured' }
  }
  try {
    const rest = new REST({ version: '10' }).setToken(token)
    const full = buildCommands()
    const body = which === 'region' && guildId !== process.env.DISCORD_GUILD_ID ? regionCommandSet(full) : full
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body })
    return { guildId, ok: true }
  } catch (e: any) {
    return { guildId, ok: false, error: e?.message || 'command registration failed' }
  }
}

export async function registerCommands(payloadArg?: any): Promise<GuildRegisterResult[]> {
  const token = process.env.DISCORD_BOT_TOKEN
  const clientId = process.env.DISCORD_CLIENT_ID
  const primaryGuildId = process.env.DISCORD_GUILD_ID

  if (!token || !clientId || !primaryGuildId) {
    return []
  }

  // Primary hub: the full command set (unchanged behavior).
  const primary = await registerCommandsForGuild(primaryGuildId, 'primary')
  const results = [primary]
  if (!primary.ok) {
    console.error('❌ Failed to register primary commands:', primary.error)
  }

  // Region servers: the region set, each guild isolated so one failure (e.g. a guild
  // missing the applications.commands scope) does not block the others.
  try {
    const payload = payloadArg ?? (await getPayload({ config: configPromise }))
    const { docs } = await payload.find({
      collection: 'discord-servers',
      where: { active: { equals: true }, isPrimary: { equals: false } },
      pagination: false,
      depth: 0,
    })
    for (const s of docs as Array<{ guildId: string; label?: string }>) {
      if (results.some(r => r.guildId === s.guildId)) continue
      const r = await registerCommandsForGuild(s.guildId, 'region')
      results.push(r)
      if (r.ok) {
        console.log(`✅ Registered region commands to ${s.label ?? s.guildId} (${s.guildId})`)
      } else {
        console.error(`❌ Region command registration failed for ${s.label ?? s.guildId} (${s.guildId}):`, r.error)
      }
    }
  } catch (e) {
    console.warn('Region command registration skipped (registry unavailable):', (e as Error).message)
    results.push({ guildId: 'registry', ok: false, error: 'Region server list unavailable' })
  }
  return results
}
