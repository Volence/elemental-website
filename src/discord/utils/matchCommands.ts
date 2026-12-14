import type { Payload, Where } from 'payload'
import type { Match, Team } from '@/payload-types'
import type { ChatInputCommandInteraction, EmbedBuilder } from 'discord.js'
import { FACEIT_DIVISIONS } from '@/utilities/divisions'

// One game day covers European evenings and the following North American evening.
export function matchDay(now = new Date()) {
  const start = new Date(now)
  start.setUTCHours(8, 0, 0, 0)
  if (start > now) start.setUTCDate(start.getUTCDate() - 1)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 1)
  const where: Where[] = [
    { date: { greater_than_equal: start.toISOString() } },
    { date: { less_than: end.toISOString() } },
    { isTournamentSlot: { not_equals: true } },
  ]
  return { start, where }
}

export function teamMatches(id: number): Where {
  return {
    or: [
      { and: [{ team1Internal: { equals: id } }, { team1Type: { not_equals: 'external' } }] },
      { and: [{ team2Internal: { equals: id } }, { team2Type: { not_equals: 'external' } }] },
      { and: [{ team: { equals: id } }, { team1Internal: { exists: false } }, { team1Type: { not_equals: 'external' } }] },
    ],
  }
}

export function sides(match: Match) {
  const first = match.team1Type === 'external' ? null : match.team1Internal ?? match.team
  const second = match.team2Type === 'external' ? null : match.team2Internal
  const left = typeof first === 'object' ? first : null
  const right = typeof second === 'object' ? second : null
  return {
    left, right,
    leftName: left?.name || match.team1External || 'TBD',
    rightName: right?.name || match.team2External || match.opponent || 'TBD',
  }
}

// Match lists put the team that owns elmtScore first.
export function displaySides(match: Match) {
  const { left, right, leftName, rightName } = sides(match)
  return !left && right
    ? { team: right, team1Name: rightName, team2Name: leftName }
    : { team: left, team1Name: leftName, team2Name: rightName }
}

export function perspective(match: Match, teamId?: number) {
  const { left, right, leftName, rightName } = sides(match)
  const away = !!right && (teamId != null ? teamId === right.id : !left)
  const our = match.score?.elmtScore
  const their = match.score?.opponentScore
  // The score belongs to the ELMT side. In a derby both sides are internal,
  // and only the second team's view needs to reverse that record.
  const reverse = away && !!left
  return {
    team: away ? right : left, opponent: away ? leftName : rightName,
    us: reverse ? their : our, them: reverse ? our : their, reverse,
  }
}

export function byDivision(matches: Match[]) {
  const groups = new Map<string, Match[]>()
  for (const m of matches) {
    const key = m.league || 'Other'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(m)
  }
  const order: string[] = [...FACEIT_DIVISIONS, 'Other']
  const position = (key: string) => order.includes(key) ? order.indexOf(key) : order.length
  return [...groups].sort(([a], [b]) => position(a) - position(b))
}

export async function commandTeam(payload: Payload, interaction: ChatInputCommandInteraction, input: string): Promise<Team | null> {
  const name = input.trim()
  const slug = name.toLowerCase()
  const result = await payload.find({
    collection: 'teams',
    where: { or: [{ slug: { equals: slug } }, { name: { like: name } }] },
    depth: 1,
    pagination: false,
  })
  const exact = result.docs.filter(t => t.slug?.toLowerCase() === slug)
  const candidates = exact.length ? exact : result.docs.filter(t => t.name.toLowerCase() === slug)
  if (candidates.length === 1) return candidates[0]
  await interaction.editReply({
    content: candidates.length ? 'More than one team matches. Try a unique team slug.' : 'Team not found. Choose a suggestion or enter the full team name.',
  })
  return null
}

export function teamColor(color: string | null | undefined, fallback: number) {
  return color && /^#?[0-9a-f]{6}$/i.test(color) ? parseInt(color.replace('#', ''), 16) : fallback
}

export function teamProfileUrl(slug: string) {
  const base = (process.env.NEXT_PUBLIC_SERVER_URL || 'https://elmt.gg').replace(/\/$/, '')
  return `${base}/teams/${encodeURIComponent(slug)}`
}

// Preserve whole entries, including their lobby links, across message boundaries.
export function pages(entries: string[], limit: number, separator = '\n\n') {
  const result: string[] = []
  let page = ''
  for (const entry of entries) {
    const line = entry.length > limit ? entry.slice(0, limit - 1) + '…' : entry
    if (page && page.length + separator.length + line.length > limit) {
      result.push(page)
      page = ''
    }
    page += (page ? separator : '') + line
  }
  if (page) result.push(page)
  return result
}

export async function sendEmbeds(interaction: ChatInputCommandInteraction, embeds: EmbedBuilder[]) {
  let batch: EmbedBuilder[] = []
  let size = 0
  let first = true
  const send = async () => {
    if (first) await interaction.editReply({ embeds: batch })
    else await interaction.followUp({ embeds: batch })
    first = false
    batch = []
    size = 0
  }
  for (const embed of embeds) {
    if (batch.length && (batch.length === 10 || size + embed.length > 6000)) await send()
    size += embed.length
    batch.push(embed)
  }
  if (batch.length) await send()
}
