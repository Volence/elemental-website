import { getDiscordClient } from '../bot'
import { getTeamAffiliations, affiliationLabel } from '@/utilities/teamAffiliations'
import { EmbedBuilder } from 'discord.js'
import type { TextChannel, Message } from 'discord.js'
import { getStreams } from '../utils/twitchAuth'
import { serviceHealth } from '../serviceHealth'

let liveRosterInterval: NodeJS.Timeout | null = null
let firstCheck: NodeJS.Timeout | null = null
let pending: Promise<{ live: number; total: number }> | null = null

const POLL_INTERVAL_MS = 3 * 60 * 1000

const rosterMessageIds: Record<string, string> = {}

export function startTwitchLiveRoster(): void {
  if (liveRosterInterval) return

  console.log('[Twitch] Starting live roster service')

  firstCheck = setTimeout(() => {
    runLiveRosterCheck().catch(console.error)
  }, 60000)

  liveRosterInterval = setInterval(() => {
    runLiveRosterCheck().catch(err => console.error('[Twitch] Unhandled poll error:', err))
  }, POLL_INTERVAL_MS)
}

export function stopTwitchLiveRoster(): void {
  if (firstCheck) clearTimeout(firstCheck)
  if (liveRosterInterval) {
    clearInterval(liveRosterInterval)
    liveRosterInterval = null
    console.log('🔴 Stopped Twitch live roster service')
  }
}

/**
 * Manually trigger a live roster check
 */
export async function triggerLiveRosterCheck(): Promise<{ live: number; total: number }> {
  return runLiveRosterCheck()
}

function getChannelForCategory(category: string): string | null {
  if (category === 'player') {
    return process.env.DISCORD_LIVE_ROSTER_PLAYERS_CHANNEL || null
  }
  // Default to creators channel
  return process.env.DISCORD_LIVE_ROSTER_CREATORS_CHANNEL || null
}

async function runLiveRosterCheck(): Promise<{ live: number; total: number }> {
  if (pending) return pending
  const start = Date.now()
  pending = refreshRoster()
  try {
    const result = await pending
    serviceHealth.record('twitch-roster', true, `${result.live}/${result.total} live`, Date.now() - start)
    return result
  } catch (err) {
    serviceHealth.record('twitch-roster', false, (err as Error).message, Date.now() - start)
    throw err
  } finally {
    pending = null
  }
}

async function refreshRoster(): Promise<{ live: number; total: number }> {
  const { getPayload } = await import('payload')
  const configPromise = await import('@/payload.config')
  const payload = await getPayload({ config: configPromise.default })

  const streamers = await payload.find({
    collection: 'twitch-streamers' as any,
    where: { active: { equals: true } },
    pagination: false,
    depth: 2,
  })

  if (streamers.docs.length === 0) {
    await updateDiscordEmbeds({})
    return { live: 0, total: 0 }
  }

  const usernames = streamers.docs.map((doc: any) => doc.twitchUsername as string)

  const liveStreams = await getStreams(usernames)
  const liveMap = new Map<string, any>()
  for (const stream of liveStreams) {
    liveMap.set(stream.user_login.toLowerCase(), stream)
  }

  // "Player for Steel" per linked person, one teams query for the whole roster.
  const teamNameCache = new Map<string, string>()
  try {
    const personIds = streamers.docs
      .map((d: any) => (d.person && typeof d.person === 'object' ? d.person.id : null))
      .filter((id: any): id is number => typeof id === 'number')
    const affiliations = await getTeamAffiliations(payload, personIds)
    for (const [pid, a] of affiliations) teamNameCache.set(String(pid), affiliationLabel(a))
  } catch {
    // Ignore team lookup errors
  }

  const liveByCategory: Record<string, any[]> = {
    'content-creator': [],
    'player': [],
  }

  let failed = 0
  for (const doc of streamers.docs) {
    const streamer = doc as any
    const username = (streamer.twitchUsername as string).toLowerCase()
    const category = (streamer.category as string) || 'content-creator'
    const stream = liveMap.get(username)

    let teamName: string | null = null
    if (streamer.person && typeof streamer.person === 'object') {
      teamName = teamNameCache.get(String(streamer.person.id)) || null
    }

    if (stream) {
      const liveData = {
        ...streamer,
        teamName,
        currentStreamTitle: stream.title,
        currentGame: stream.game_name,
        viewerCount: stream.viewer_count,
        thumbnailUrl: stream.thumbnail_url
          ?.replace('{width}', '440')
          ?.replace('{height}', '248'),
        streamStartedAt: stream.started_at,
      }

      if (liveByCategory[category]) {
        liveByCategory[category].push(liveData)
      }

      try {
        await payload.update({
          collection: 'twitch-streamers' as any,
          id: doc.id,
          data: {
            isLive: true,
            currentStreamTitle: stream.title,
            currentGame: stream.game_name,
            viewerCount: stream.viewer_count,
            thumbnailUrl: stream.thumbnail_url
              ?.replace('{width}', '440')
              ?.replace('{height}', '248'),
            streamStartedAt: stream.started_at,
          } as any,
        })
      } catch (err) {
        failed++
        console.error(`[Twitch] Failed to update live status for ${username}:`, err)
      }
    } else {
      if (streamer.isLive) {
        try {
          await payload.update({
            collection: 'twitch-streamers' as any,
            id: doc.id,
            data: {
              isLive: false,
              currentStreamTitle: null,
              currentGame: null,
              viewerCount: null,
              thumbnailUrl: null,
              streamStartedAt: null,
            } as any,
          })
        } catch (err) {
          failed++
          console.error(`[Twitch] Failed to update offline status for ${username}:`, err)
        }
      }
    }
  }

  let totalLive = 0
  for (const category of ['content-creator', 'player'] as const) {
    const liveStreamers = liveByCategory[category] || []
    liveStreamers.sort((a, b) => (b.viewerCount || 0) - (a.viewerCount || 0))
    totalLive += liveStreamers.length
  }

  await updateDiscordEmbeds(liveByCategory)
  if (failed) throw new Error(`Could not save ${failed} streamer updates`)
  return { live: totalLive, total: streamers.docs.length }
}

async function updateDiscordEmbeds(liveByCategory: Record<string, any[]>): Promise<void> {
  const creatorsChannel = process.env.DISCORD_LIVE_ROSTER_CREATORS_CHANNEL
  const playersChannel = process.env.DISCORD_LIVE_ROSTER_PLAYERS_CHANNEL
  if (!creatorsChannel && !playersChannel) return

  const client = getDiscordClient()
  if (!client) throw new Error('Discord client unavailable')
  const failures: string[] = []
  for (const category of ['content-creator', 'player'] as const) {
    const channelId = getChannelForCategory(category)
    if (!channelId) continue
    try {
      const channel = await client.channels.fetch(channelId) as TextChannel
      if (!channel?.isTextBased()) throw new Error('Cannot access roster channel')
      const streamers = liveByCategory[category] || []
      const embeds = streamers.length ? buildStreamerEmbeds(streamers, category) : [buildOfflineEmbed(category)]
      const offlineTitle = buildOfflineEmbed(category).data.title
      const liveFooter = category === 'player' ? /^\d+ players? live • Updated$/ : /^\d+ creators? live • Updated$/
      const matches = (m: Message) => {
        if (m.author.id !== client.user?.id || m.content || m.interactionMetadata) return false
        const last = m.embeds.at(-1)
        return (last?.title === offlineTitle && last?.footer?.text === 'Updated') || liveFooter.test(last?.footer?.text ?? '')
      }

      const key = `${channelId}:${category}`
      const id = rosterMessageIds[key]
      let post = id ? await channel.messages.fetch(id).catch(err => {
        if (err.code !== 10008) throw err
        return null
      }) : null
      if (!post || !matches(post)) {
        const history = await channel.messages.fetch({ limit: 100 })
        post = history.find(matches) ?? null
      }
      // A failed edit is retried on the next check. Never create a second
      // roster just because Discord rejected an edit or history lookup.
      if (post) await post.edit({ embeds })
      else post = await channel.send({ embeds })
      rosterMessageIds[key] = post.id
    } catch (err) {
      failures.push(`${category}: ${(err as Error).message}`)
    }
  }
  if (failures.length) throw new Error(failures.join(', '))
}

/**
 * Build individual embed cards for each live streamer.
 * Top 8 get individual cards; if >8, the 9th embed is a summary of the rest.
 * This keeps us within Discord's 10-embed-per-message limit.
 */
function buildStreamerEmbeds(liveStreamers: any[], category: string): EmbedBuilder[] {
  const isPlayers = category === 'player'
  const accentColor = isPlayers ? 0x3B82F6 : 0x9146FF // Blue for players, Purple for creators

  // Split into featured (individual cards) and overflow (summary)
  const MAX_INDIVIDUAL = liveStreamers.length > 9 ? 8 : liveStreamers.length
  const featured = liveStreamers.slice(0, MAX_INDIVIDUAL)
  const overflow = liveStreamers.slice(MAX_INDIVIDUAL)

  const embeds: EmbedBuilder[] = featured.map((streamer) => {
    const username = streamer.twitchUsername || streamer.displayName
    // Name priority: Person name > displayName > twitchUsername
    const personName = streamer.person && typeof streamer.person === 'object' ? streamer.person.name : null
    const displayName = personName || streamer.displayName || streamer.twitchUsername
    const game = streamer.currentGame || 'Just Chatting'
    const viewers = streamer.viewerCount || 0
    const title = streamer.currentStreamTitle || 'Untitled Stream'
    const bio = streamer.bio || null
    const teamName = streamer.teamName || null

    // Stream duration
    let duration = ''
    if (streamer.streamStartedAt) {
      const started = new Date(streamer.streamStartedAt).getTime()
      const elapsed = Date.now() - started
      const hours = Math.floor(elapsed / 3600000)
      const minutes = Math.floor((elapsed % 3600000) / 60000)
      duration = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`
    }

    // Build subtitle line (bio, team, or both)
    const subtitleParts: string[] = []
    if (bio) subtitleParts.push(bio)
    if (teamName) subtitleParts.push(`🛡️ ${teamName}`)
    const subtitle = subtitleParts.length > 0 ? `*${subtitleParts.join(' • ')}*` : ''

    const embed = new EmbedBuilder()
      .setColor(accentColor)
      .setAuthor({
        name: `🔴 ${displayName.slice(0, 80)} is live!`,
        url: `https://twitch.tv/${username}`,
        iconURL: streamer.profileImageUrl || undefined,
      })
      .setURL(`https://twitch.tv/${username}`)
      .setTitle(title.length > 256 ? title.substring(0, 253) + '...' : title)

    // Description: subtitle + stats
    const descLines: string[] = []
    if (subtitle) descLines.push(subtitle.slice(0, 120))
    descLines.push(`🎮 ${game.slice(0, 60)} • 👁 ${viewers.toLocaleString()} viewers${duration ? ` • ⏱ ${duration}` : ''}`)
    embed.setDescription(descLines.join('\n'))

    // Stream preview thumbnail
    if (streamer.thumbnailUrl) {
      embed.setImage(streamer.thumbnailUrl)
    }

    return embed
  })

  // Build overflow summary embed if there are more streamers
  if (overflow.length > 0) {
    const overflowLines = overflow.map((s: any) => {
      const personName = s.person && typeof s.person === 'object' ? s.person.name : null
      const name = personName || s.displayName || s.twitchUsername
      const game = s.currentGame || 'Just Chatting'
      const viewers = s.viewerCount || 0
      return `**[${name}](https://twitch.tv/${s.twitchUsername})** - ${game} • 👁 ${viewers.toLocaleString()}`
    })

    const summary = overflowLines.join('\n')
    const overflowEmbed = new EmbedBuilder()
      .setColor(accentColor)
      .setTitle(`➕ ${overflow.length} more ${isPlayers ? 'player' : 'creator'}${overflow.length !== 1 ? 's' : ''} also live`)
      .setDescription(summary.length <= 1100 ? summary
        : summary.slice(0, 1100).split('\n').slice(0, -1).concat('…').join('\n'))

    embeds.push(overflowEmbed)
  }

  // Footer on the last embed
  const lastEmbed = embeds[embeds.length - 1]
  const totalLabel = isPlayers ? 'player' : 'creator'
  lastEmbed.setTimestamp()
  lastEmbed.setFooter({ text: `${liveStreamers.length} ${totalLabel}${liveStreamers.length !== 1 ? 's' : ''} live • Updated` })

  return embeds
}

/**
 * Build a polished "no one is live" embed
 */
function buildOfflineEmbed(category: string): EmbedBuilder {
  const isPlayers = category === 'player'

  return new EmbedBuilder()
    .setColor(0x2B2D31) // Discord dark background color
    .setTitle(isPlayers ? '🎮 Players Currently Live' : '🎥 Content Creators Live')
    .setDescription(
      isPlayers
        ? '*No players are live right now.*\n\nCheck back later to see who\'s streaming! 💤'
        : '*No content creators are live right now.*\n\nCheck back later to see who\'s streaming! 💤'
    )
    .setTimestamp()
    .setFooter({ text: 'Updated' })
}
