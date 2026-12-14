import type { ChatInputCommandInteraction, EmbedBuilder } from 'discord.js'
import { withKeyedLock } from '@/utilities/keyedLock'
import { cleanMatchTitle } from '@/utilities/teamName'
import { sides } from '../utils/matchCommands'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { ON_BROADCAST_SCHEDULE } from '@/utilities/productionCoverage'

// Event type emojis
const EVENT_TYPE_EMOJI: Record<string, string> = {
  'faceit': '🏆',
  'owcs': '⚔️',
  'community': '🎉',
  'internal': '🏠',
}

// Internal event type emojis
const INTERNAL_TYPE_EMOJI: Record<string, string> = {
  'seminar': '🎓',
  'pugs': '🎮',
  'internal-tournament': '🏅',
  'other': '📋',
}

// Format a Discord timestamp
function formatDiscordTimestamp(date: Date, style: 'd' | 'D' | 't' | 'T' | 'f' | 'F' | 'R' = 'f'): string {
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`
}

// Format date range for display
function formatDateRange(start: Date, end?: Date): string {
  if (!end || start.getTime() === end.getTime()) {
    return formatDiscordTimestamp(start, 'f')
  }
  
  // Check if same day
  const sameDay = start.toDateString() === end.toDateString()
  if (sameDay) {
    return `${formatDiscordTimestamp(start, 'f')} - ${formatDiscordTimestamp(end, 't')}`
  }
  
  return `${formatDiscordTimestamp(start, 'D')} - ${formatDiscordTimestamp(end, 'D')}`
}

// Build links string
function formatLinks(links: Array<{ label: string | null; url: string | null }> | null | undefined): string {
  if (!links || links.length === 0) return ''
  
  return links
    .filter(link => link.label && link.url)
    .map(link => `[${link.label}](${link.url})`)
    .join(' • ')
}

function fitEvents(entries: string[], budget: number) {
  const text = entries.join('').trim()
  if (text.length <= budget) return text
  const site = (process.env.NEXT_PUBLIC_SERVER_URL || 'https://elmt.gg').replace(/\/$/, '')
  const more = `[View the full calendar](${site}/calendar)`
  let result = ''
  for (const entry of entries) {
    if (result.length + entry.length + more.length + 1 > budget) break
    result += entry
  }
  return result + (result ? '\n' : '') + more
}

async function calendarData() {
  const payload = await getPayload({ config: configPromise })
  const now = new Date()
  const sixtyDaysFromNow = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000)

  // Fetch global calendar events
  const events = await payload.find({
    collection: 'global-calendar-events',
    where: {
      and: [
        { publishToDiscord: { equals: true } },
        {
          or: [
            { dateStart: { greater_than_equal: now.toISOString() } },
            { dateEnd: { greater_than_equal: now.toISOString() } },
          ],
        },
        { dateStart: { less_than: sixtyDaysFromNow.toISOString() } },
      ],
    },
    sort: 'dateStart',
    pagination: false,
    depth: 0,
  })

  // Fetch broadcast matches (those marked for schedule, like on the website)
  const matches = await payload.find({
    collection: 'matches',
    where: {
      and: [
        { date: { greater_than_equal: now.toISOString() } },
        { date: { less_than: sixtyDaysFromNow.toISOString() } },
        ...ON_BROADCAST_SCHEDULE,
      ],
    },
    sort: 'date',
    pagination: false,
    depth: 1,
  })

  // Convert matches to calendar event format
  const matchEvents = matches.docs.map((match: any) => ({
    id: match.id,
    title: cleanMatchTitle(match.title || `${sides(match).leftName} vs ${sides(match).rightName}`),
    eventType: 'match' as const,
    dateStart: match.date,
    dateEnd: match.date,
    region: match.region || 'NA',
    league: match.league || 'FACEIT',
    streamUrl: match.stream?.url,
  }))

  return { events, matchEvents }
}

export async function handleCalendar(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply()
  
  try {
    const filterType = interaction.options.getString('type') || 'all'
    const { events, matchEvents } = await calendarData()

    // Categorize and filter events based on the selected type
    let filteredEvents: any[] = []
    
    if (filterType === 'all') {
      // Combine all events
      filteredEvents = [
        ...events.docs.map((e: any) => ({ ...e, sortDate: new Date(e.dateStart) })),
        ...matchEvents.map((m: any) => ({ ...m, sortDate: new Date(m.dateStart) })),
      ]
    } else if (filterType === 'competitive') {
      // FaceIt + OWCS
      filteredEvents = (events.docs as any[])
        .filter(e => e.eventType === 'faceit' || e.eventType === 'owcs')
        .map((e: any) => ({ ...e, sortDate: new Date(e.dateStart) }))
    } else if (filterType === 'broadcasts') {
      // Streamed matches only
      filteredEvents = matchEvents.map((m: any) => ({ ...m, sortDate: new Date(m.dateStart) }))
    } else if (filterType === 'seminars') {
      // Internal seminars
      filteredEvents = (events.docs as any[])
        .filter(e => e.eventType === 'internal' && e.internalEventType === 'seminar')
        .map((e: any) => ({ ...e, sortDate: new Date(e.dateStart) }))
    } else if (filterType === 'internal') {
      // Internal events (excluding seminars, which have their own category)
      filteredEvents = (events.docs as any[])
        .filter(e => e.eventType === 'internal' && e.internalEventType !== 'seminar')
        .map((e: any) => ({ ...e, sortDate: new Date(e.dateStart) }))
    } else if (filterType === 'community') {
      // Community events
      filteredEvents = (events.docs as any[])
        .filter(e => e.eventType === 'community')
        .map((e: any) => ({ ...e, sortDate: new Date(e.dateStart) }))
    }
    
    // Sort by date
    filteredEvents.sort((a, b) => a.sortDate.getTime() - b.sortDate.getTime())
    
    // Get filter name for display
    const filterNames: Record<string, string> = {
      all: 'All Events',
      competitive: 'Competitive Events',
      broadcasts: 'Broadcast Schedule',
      seminars: 'Seminars',
      internal: 'Internal Events',
      community: 'Community Events',
    }
    const filterName = filterNames[filterType] || 'Events'
    
    if (filteredEvents.length === 0) {
      await interaction.editReply({
        content: `📅 No upcoming ${filterName.toLowerCase()} scheduled for the next 60 days.`,
      })
      return
    }
    
    // Build embed content
    const entries: string[] = []
    for (const event of filteredEvents) {
      let description = ''
      // Check if this is a match or a calendar event
      const isMatch = event.eventType === 'match'
      
      // Get emoji based on event type
      let emoji = '📅'
      if (isMatch) {
        emoji = '📺' // TV emoji for broadcast matches
      } else {
        emoji = EVENT_TYPE_EMOJI[event.eventType] || '📅'
        if (event.eventType === 'internal' && event.internalEventType) {
          emoji = INTERNAL_TYPE_EMOJI[event.internalEventType] || emoji
        }
      }
      
      // Region badge
      const regionBadge = event.region && event.region !== 'global' 
        ? ` **[${event.region.toUpperCase()}]**` 
        : ''
      
      // Date formatting
      const dateStart = new Date(event.dateStart)
      const dateEnd = event.dateEnd ? new Date(event.dateEnd) : undefined
      const dateStr = formatDateRange(dateStart, dateEnd)
      
      // Links (for calendar events) or stream (for matches)
      let linksStr = ''
      if (isMatch && event.streamUrl) {
        linksStr = `[Watch Live](${event.streamUrl})`
      } else if (!isMatch && event.links) {
        linksStr = formatLinks(event.links)
      }
      
      // League info for matches
      const leagueInfo = isMatch ? ` • ${event.league}` : ''
      
      // Build event entry
      description += `${emoji} **${event.title}**${regionBadge}${leagueInfo}\n`
      description += `   📆 ${dateStr}\n`
      if (linksStr) {
        description += `   🔗 ${linksStr}\n`
      }
      entries.push(description + '\n')
    }
    
    // Create embed
    const { EmbedBuilder } = await import('discord.js')
    const embed = new EmbedBuilder()
      .setTitle(`📅 ${filterName}`)
      .setDescription(fitEvents(entries, 4096))
      .setColor(0x5865F2) // Discord blurple
      .setFooter({ 
        text: `Last updated: ${new Date().toLocaleString('en-US', { 
          month: 'short', 
          day: 'numeric', 
          hour: 'numeric', 
          minute: '2-digit',
          hour12: true 
        })}` 
      })
    
    await interaction.editReply({
      embeds: [embed],
    })
    
  } catch (error) {
    console.error('[Calendar Command] Error:', error)
    await interaction.editReply({
      content: '❌ Failed to fetch calendar events. Please try again later.',
    })
  }
}

// Category definitions with colors and emojis for the channel calendar
const CALENDAR_CATEGORIES = {
  competitive: {
    title: '⚔️ Competitive Events',
    color: 0xFF9A00, // Gold/Orange
  },
  broadcasts: {
    title: '📺 Broadcast Schedule',
    color: 0x9146FF, // Twitch Purple
  },
  seminars: {
    title: '🎓 Seminars',
    color: 0x5865F2, // Discord Blurple
  },
  internal: {
    title: '🏠 Internal Events',
    color: 0x1ABC9C, // Teal
  },
  community: {
    title: '🎉 Community Events',
    color: 0x57F287, // Green
  },
}

/**
 * Update the auto-updating calendar messages in a designated channel
 * Creates separate color-coded embeds for each category
 */
export async function updateCalendarChannel(): Promise<void> {
  return withKeyedLock('discord-calendar-channel', writeCalendarChannel)
}

async function writeCalendarChannel(): Promise<void> {
  const channelId = process.env.DISCORD_CALENDAR_CHANNEL_ID || '1463686479850242171'
  
  
  try {
    const { ensureDiscordClient } = await import('../bot')
    const client = await ensureDiscordClient()
    if (!client) {
      console.warn('[Calendar] Discord client is null - bot not initialized. Check DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, DISCORD_CLIENT_ID env vars.')
      return
    }
    
    const channel = await client.channels.fetch(channelId)
    if (!channel || !channel.isTextBased()) {
      console.warn(`[Calendar] Channel ${channelId} not found or not text-based`)
      return
    }
    
    const { events, matchEvents } = await calendarData()

    // Categorize events
    const categorizedEvents: Record<string, any[]> = {
      competitive: [],
      broadcasts: [],
      seminars: [],
      internal: [],
      community: [],
    }
    
    // Categorize calendar events
    for (const event of events.docs as any[]) {
      if (event.eventType === 'faceit' || event.eventType === 'owcs') {
        categorizedEvents.competitive.push(event)
      } else if (event.eventType === 'community') {
        categorizedEvents.community.push(event)
      } else if (event.eventType === 'internal') {
        if (event.internalEventType === 'seminar') {
          categorizedEvents.seminars.push(event)
        } else {
          categorizedEvents.internal.push(event)
        }
      }
    }
    
    // Add matches to broadcasts
    categorizedEvents.broadcasts = matchEvents
    
    // Sort each category by date
    for (const key of Object.keys(categorizedEvents)) {
      categorizedEvents[key].sort((a, b) => 
        new Date(a.dateStart).getTime() - new Date(b.dateStart).getTime()
      )
    }
    
    const { EmbedBuilder } = await import('discord.js')
    const textChannel = channel as import('discord.js').TextChannel
    
    // Build embeds for each category
    const embeds: import('discord.js').EmbedBuilder[] = []
    
    const groups = Object.entries(CALENDAR_CATEGORIES).filter(([key]) => categorizedEvents[key].length)
    // Leave room for the category names and footer in Discord's combined embed limit.
    let remaining = 5650
    for (const [categoryKey, category] of groups) {
      const categoryEvents = categorizedEvents[categoryKey]
      
      const entries: string[] = []
      for (const event of categoryEvents) {
        let description = ''
        const isMatch = event.eventType === 'match'
        
        // Region badge
        const regionBadge = event.region && event.region !== 'global' 
          ? ` **[${String(event.region).toUpperCase()}]**` 
          : ''
        
        // Date formatting
        const dateStart = new Date(event.dateStart)
        const dateEnd = event.dateEnd ? new Date(event.dateEnd) : undefined
        const dateStr = formatDateRange(dateStart, dateEnd)
        
        // Links
        let linksStr = ''
        if (isMatch && event.streamUrl) {
          linksStr = `[Watch Live](${event.streamUrl})`
        } else if (!isMatch && event.links) {
          linksStr = formatLinks(event.links)
        }
        
        // League info for matches
        const leagueInfo = isMatch ? ` • ${event.league}` : ''
        
        // Build event entry
        description += `• **${event.title}**${regionBadge}${leagueInfo}\n`
        description += `  📆 ${dateStr}`
        if (linksStr) {
          description += ` • 🔗 ${linksStr}`
        }
        entries.push(description + '\n')
      }
      
      const description = fitEvents(entries, Math.min(4096, Math.floor(remaining / (groups.length - embeds.length))))
      remaining -= description.length
      const embed = new EmbedBuilder()
        .setTitle(category.title)
        .setDescription(description.trim())
        .setColor(category.color)
      
      embeds.push(embed)
    }
    
    // Add a footer to the last embed
    if (embeds.length > 0) {
      embeds[embeds.length - 1].setFooter({
        text: `Last updated: ${new Date().toLocaleString('en-US', { 
          month: 'short', 
          day: 'numeric', 
          hour: 'numeric', 
          minute: '2-digit',
          hour12: true 
        })}`
      })
    }
    
    // If no events at all, create a single embed
    if (embeds.length === 0) {
      const emptyEmbed = new EmbedBuilder()
        .setTitle('📅 Upcoming Events')
        .setDescription('*No upcoming events scheduled for the next 60 days.*')
        .setColor(0x5865F2)
        .setFooter({
          text: `Last updated: ${new Date().toLocaleString('en-US', { 
            month: 'short', 
            day: 'numeric', 
            hour: 'numeric', 
            minute: '2-digit',
            hour12: true 
          })}`
        })
      embeds.push(emptyEmbed)
    }
    
    // Find existing bot message or create new one
    const calendarTitles = new Set(['📅 Upcoming Events', ...Object.values(CALENDAR_CATEGORIES).map(c => c.title)])
    const messages = await textChannel.messages.fetch({ limit: 100 })
    const existingMessage = messages.find(
      m => m.author.id === client.user?.id && !m.interactionMetadata &&
        m.embeds.length > 0 && m.embeds.every(e => calendarTitles.has(e.title ?? '')) &&
        m.embeds.at(-1)?.footer?.text.startsWith('Last updated:')
    )
    
    // Edit existing message or post new one (Discord allows up to 10 embeds per message)
    if (existingMessage) {
      await existingMessage.edit({ embeds })
    } else {
      await textChannel.send({ embeds })
    }
    
  } catch (error) {
    console.error('[Calendar] Error updating calendar channel:', error)
  }
}


// The channel post only changes when something rebuilds it. Match saves and an
// hourly tick both rebuild it, so new broadcasts appear and finished ones drop off.
const CALENDAR_REFRESH_DEBOUNCE_MS = 8_000
const CALENDAR_REFRESH_INTERVAL_MS = 60 * 60 * 1000

let calendarRefreshTimer: NodeJS.Timeout | null = null
let calendarIntervalTimer: NodeJS.Timeout | null = null

/** Debounced rebuild; a burst of match saves collapses into one Discord edit. */
export function scheduleCalendarChannelRefresh(): void {
  if (calendarRefreshTimer) clearTimeout(calendarRefreshTimer)
  calendarRefreshTimer = setTimeout(() => {
    calendarRefreshTimer = null
    void updateCalendarChannel()
  }, CALENDAR_REFRESH_DEBOUNCE_MS)
}

export function startCalendarChannelRefresh(): void {
  if (calendarIntervalTimer) return
  void updateCalendarChannel()
  calendarIntervalTimer = setInterval(() => void updateCalendarChannel(), CALENDAR_REFRESH_INTERVAL_MS)
}

export function stopCalendarChannelRefresh(): void {
  if (calendarIntervalTimer) {
    clearInterval(calendarIntervalTimer)
    calendarIntervalTimer = null
  }
  if (calendarRefreshTimer) {
    clearTimeout(calendarRefreshTimer)
    calendarRefreshTimer = null
  }
}
