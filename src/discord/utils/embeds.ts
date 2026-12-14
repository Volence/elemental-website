import { teamColor, teamProfileUrl } from './matchCommands'
import { EmbedBuilder } from 'discord.js'
import type { Payload } from 'payload'

/**
 * Get logo URL from team, prioritizing filename-based static path
 */
function getTeamLogoUrl(logo: unknown): string | null {
  if (!logo) return null
  if (typeof logo === 'string') return logo
  if (typeof logo === 'object' && logo !== null) {
    const logoObj = logo as { url?: string | null; filename?: string | null }
    // Prefer filename-based static path (no auth required)
    if (logoObj.filename) {
      return `/graphics-assets/${logoObj.filename}`
    }
    // Fallback to API url
    if (logoObj.url) return logoObj.url
  }
  return null
}

/**
 * Build an enhanced team info embed with SR, logo, and proper formatting
 */
export async function buildEnhancedTeamEmbed(team: any, payload: Payload): Promise<EmbedBuilder> {
  const embed = new EmbedBuilder()
    .setTitle(team.name)
    .setColor(teamColor(team.brandingPrimary || team.themeColor, getRegionColor(team.region)))

  // Add URL to team's website page
  if (team.slug) {
    embed.setURL(teamProfileUrl(team.slug))
  }

  // Team logo - ensure absolute URL
  const logoPath = getTeamLogoUrl(team.logo)
  if (logoPath) {
    const absoluteLogoUrl = getAbsoluteUrl(logoPath)
    embed.setThumbnail(absoluteLogoUrl)
  }

  // Build clean description with region and rating
  const descParts: string[] = []
  if (team.region) {
    descParts.push(`**${team.region}**`)
  }
  if (team.rating) {
    descParts.push(/\d/.test(team.rating) ? `**SR ${team.rating}**` : `**${team.rating}**`)
  }
  if (descParts.length) {
    embed.setDescription(descParts.join('  •  ') + '\n\u200B') // Add blank line
  }

  // Fetch and display FaceIt stats if available
  if (team.faceitEnabled && team.faceitTeamId) {
    try {
      const seasons = await payload.find({
        collection: 'faceit-seasons',
        where: {
          team: { equals: team.id },
          isActive: { equals: true },
        },
        limit: 1,
      })

      if (seasons.docs.length) {
        const season = seasons.docs[0]
        const standings = season.standings || {}
        const wins = standings.wins || 0
        const losses = standings.losses || 0
        const rank = standings.currentRank
        const total = standings.totalTeams

        const faceitInfo: string[] = []
        faceitInfo.push(`**${season.division || 'Unranked'}** ${season.region || ''}`)
        faceitInfo.push(`Record: **${wins}-${losses}**`)
        if (rank && total) {
          faceitInfo.push(`Rank: **#${rank}** of ${total}`)
        }

        embed.addFields({
          name: 'Faceit Competitive',
          value: faceitInfo.join('\n') + '\n\u200B',
          inline: false,
        })
      }

      // Check for playoff season (may be separate from active regular season)
      const playoffSeasons = await payload.find({
        collection: 'faceit-seasons',
        where: {
          team: { equals: team.id },
          inPlayoffs: { equals: true },
        },
        limit: 1,
      })

      if (playoffSeasons.docs.length) {
        const ps = playoffSeasons.docs[0] as any
        const pw = ps.playoffStandings?.wins || 0
        const pl = ps.playoffStandings?.losses || 0
        const eliminated = ps.playoffStandings?.eliminated

        const playoffInfo: string[] = []
        playoffInfo.push(`**${ps.division || ''} ${ps.region || ''}** Playoffs`)
        playoffInfo.push(`Record: **${pw}-${pl}**`)
        if (eliminated) playoffInfo.push('Eliminated')

        embed.addFields({
          name: 'Playoffs',
          value: playoffInfo.join('\n') + '\n\u200B',
          inline: false,
        })
      }
    } catch (error) {
      console.error('Error fetching FaceIt data:', error)
    }
  }

  // Roster - cleaner formatting
  if (team.roster && team.roster.length > 0) {
    const rosterByRole = {
      tank: [] as string[],
      dps: [] as string[],
      support: [] as string[],
    }

    for (const player of team.roster) {
      const personName = getPersonNameFromRelation(player.person)
      if (personName) {
        const role = (player.role || '').toLowerCase()
        if (role.includes('tank')) {
          rosterByRole.tank.push(personName)
        } else if (role.includes('dps')) {
          rosterByRole.dps.push(personName)
        } else if (role.includes('support')) {
          rosterByRole.support.push(personName)
        }
      }
    }

    const rosterLines: string[] = []
    if (rosterByRole.tank.length) rosterLines.push(`**Tank**\n${rosterByRole.tank.join(', ')}`)
    if (rosterByRole.dps.length) rosterLines.push(`**DPS**\n${rosterByRole.dps.join(', ')}`)
    if (rosterByRole.support.length) rosterLines.push(`**Support**\n${rosterByRole.support.join(', ')}`)

    if (rosterLines.length) {
      embed.addFields({
        name: 'Roster',
        value: (rosterLines.join('\n\n') + '\n\u200B').slice(0, 1024),
        inline: false,
      })
    }
  }

  // Subs
  if (team.subs && team.subs.length > 0) {
    const subs = team.subs
      .map((sub: any) => getPersonNameFromRelation(sub.person))
      .filter(Boolean)
    
    if (subs.length) {
      embed.addFields({
        name: 'Subs',
        value: (subs.join(', ') + '\n\u200B').slice(0, 1024),
        inline: false,
      })
    }
  }

  // Staff (managers and coaches) - cleaner formatting
  const staffLines: string[] = []
  if (team.manager && team.manager.length > 0) {
    const names = team.manager.map((m: any) => getPersonNameFromRelation(m.person)).filter(Boolean)
    if (names.length) staffLines.push(`**Manager**\n${names.join(', ')}`)
  }
  if (team.coaches && team.coaches.length > 0) {
    const names = team.coaches.map((c: any) => getPersonNameFromRelation(c.person)).filter(Boolean)
    if (names.length) staffLines.push(`**Coach**\n${names.join(', ')}`)
  }
  const captains = (team.captain ?? []).map((row: any) => getPersonNameFromRelation(row.person)).filter(Boolean)
  if (captains.length) staffLines.push(`**Captain**\n${captains.join(', ')}`)
  const coCaptain = getPersonNameFromRelation(team.coCaptain)
  if (coCaptain) staffLines.push(`**Co-captain**\n${coCaptain}`)
  if (staffLines.length) {
    embed.addFields({
      name: 'Staff',
      value: staffLines.join('\n\n').slice(0, 1024),
      inline: false,
    })
  }

  embed.setFooter({ text: `Last updated` })
  embed.setTimestamp(new Date(team.updatedAt || Date.now()))

  return embed
}

/**
 * Get person name from a relationship (populated or ID)
 */
function getPersonNameFromRelation(personRef: any): string {
  if (!personRef) return ''
  if (typeof personRef === 'object' && personRef.name) {
    return personRef.name
  }
  return ''
}

/**
 * Build a Discord embed for a team card
 */
export async function buildTeamEmbed(team: any): Promise<EmbedBuilder> {
  const embed = new EmbedBuilder()

  // Team name as title with link to team page
  embed.setTitle(team.name)
  
  // Add URL to team's website page
  if (team.slug) {
    embed.setURL(teamProfileUrl(team.slug))
  }

  // Team logo as thumbnail
  const logoPath = getTeamLogoUrl(team.logo)
  if (logoPath) {
    const absoluteLogoUrl = getAbsoluteUrl(logoPath)
    embed.setThumbnail(absoluteLogoUrl)
  }

  // Competitive rating badge
  if (team.competitiveRating) {
    embed.setDescription(/\d/.test(team.competitiveRating) ? `**SR:** ${team.competitiveRating}` : `**${team.competitiveRating}**`)
  }

  // Region
  if (team.region) {
    embed.addFields({
      name: '🌍 Region',
      value: team.region,
      inline: true,
    })
  }

  // Division (if available from FaceIt League)
  const division = typeof team.currentFaceitLeague === 'object' && team.currentFaceitLeague?.division
    ? team.currentFaceitLeague.division
    : null
  
  if (division) {
    embed.addFields({
      name: '🏆 Division',
      value: division,
      inline: true,
    })
  }

  // Roster
  const rosterText = await formatRoster(team)
  if (rosterText) {
    embed.addFields({
      name: '👥 Roster',
      value: rosterText,
      inline: false,
    })
  }

  // Staff (Managers, Coaches)
  const staffText = formatTeamStaff(team)
  if (staffText) {
    embed.addFields({
      name: '🎯 Staff',
      value: staffText,
      inline: false,
    })
  }

  // FaceIt stats (if available)
  const faceitText = await formatFaceitStats(team)
  if (faceitText) {
    embed.addFields({
      name: '📊 FaceIt',
      value: faceitText,
      inline: false,
    })
  }

  // Color based on branding primary, then region, then default
  const teamColor = team.brandingPrimary || team.themeColor
  const color = teamColor ? parseInt(teamColor.replace('#', ''), 16) : getRegionColor(team.region)
  embed.setColor(color)

  // Footer with last updated
  embed.setFooter({
    text: `Last updated`,
  })
  embed.setTimestamp(new Date())

  return embed
}

/**
 * Get color for staff department (matching website)
 */
export function getStaffDepartmentColor(departmentName: string): number {
  const colorMap: Record<string, number> = {
    'Owner': 0xFBBF24,           // Yellow-500
    'Co-Owner': 0xF97316,        // Orange-500
    'Administration': 0x8B5CF6,  // Violet-500
    'HR Staff': 0x22C55E,        // Green-500
    'Region Leads': 0x14B8A6,    // Teal-500
    'Event Manager': 0xA855F7,   // Purple-500
    'Social Manager': 0x06B6D4,  // Cyan-500
    'Marketing': 0xD946EF,       // Fuchsia-500
    'Graphics Staff': 0xF97316,  // Orange-500
    'Media Editor Staff': 0xEF4444, // Red-500
    // Production staff
    'Caster': 0xA855F7,          // Purple-500
    'Production': 0x3B82F6,      // Blue-500 (for all non-caster production)
    'Observer': 0x3B82F6,        // Blue-500
    'Producer': 0xEAB308,        // Yellow-500
    'Observer/Producer': 0x06B6D4, // Cyan-500
    'Observer/Producer/Caster': 0xEC4899, // Pink-500
  }
  return colorMap[departmentName] || 0x9b59b6 // Default purple
}

/**
 * Get role icon for staff department
 */
export function getStaffRoleIcon(departmentName: string): string {
  const iconMap: Record<string, string> = {
    'Owner': '👑',
    'Co-Owner': '⭐',
    'Administration': '📋',
    'HR Staff': '🤝',
    'Region Leads': '🌍',
    'Event Manager': '📅',
    'Social Manager': '📱',
    'Marketing': '📣',
    'Graphics Staff': '🎨',
    'Media Editor Staff': '🎬',
    'Caster': '🎙️',
    'Production': '🎥',
  }
  return iconMap[departmentName] || '📋'
}

/**
 * Build a Discord embed for a staff department card. `members` is a groupPeopleByTitle()
 * group's `members` array (or the merged Caster/Production lists teamCards.ts builds from
 * several such groups) - `{ person, isLead, regions }`, one row per person, lead names
 * starred.
 */
export function buildStaffEmbed(departmentName: string, members: Array<{ person: { name?: string | null } | null | undefined; isLead?: boolean; regions?: string[] }>): EmbedBuilder {
  const icon = getStaffRoleIcon(departmentName)

  const embed = new EmbedBuilder()
    .setTitle(`${icon} ${departmentName}`)
    .setColor(getStaffDepartmentColor(departmentName))

  // Extract staff names, lead first (starred) then everyone else
  const staffNames: string[] = []

  const regionLabels: Record<string, string> = {
    na: 'NA', emea: 'EMEA', sa: 'SA', oce: 'OCE', apac: 'APAC', sea: 'SEA',
  }

  for (const member of members) {
    const name = member.person?.name
    if (!name) continue

    const regions = member.regions
    const regionStr = regions && regions.length > 0
      ? ` (${regions.map((r: string) => regionLabels[r] || r.toUpperCase()).join(', ')})`
      : ''
    const prefix = member.isLead ? '⭐' : '•'
    staffNames.push(`${prefix} ${name}${regionStr}`)
  }

  // Display names one per line with bullet points
  if (staffNames.length > 0) {
    embed.setDescription(staffNames.join('\n'))
    embed.setFooter({ text: `${staffNames.length} member${staffNames.length !== 1 ? 's' : ''}` })
  } else {
    embed.setDescription('_No staff members_')
  }

  return embed
}

/**
 * Format team roster with roles
 */
async function formatRoster(team: any): Promise<string> {
  const roster = team.roster || []
  if (!roster.length) return ''

  // Group by role
  const tanks: string[] = []
  const dps: string[] = []
  const supports: string[] = []
  const flex: string[] = []

  for (const player of roster) {
    const name = await getPersonName(player.person)
    const role = player.role?.toLowerCase() || 'flex'

    if (role.includes('tank')) {
      tanks.push(name)
    } else if (role.includes('dps') || role.includes('damage')) {
      dps.push(name)
    } else if (role.includes('support')) {
      supports.push(name)
    } else {
      flex.push(name)
    }
  }

  const lines: string[] = []
  if (tanks.length) lines.push(`🛡️ Tank: ${tanks.join(', ')}`)
  if (dps.length) lines.push(`⚔️ DPS: ${dps.join(', ')}`)
  if (supports.length) lines.push(`💚 Support: ${supports.join(', ')}`)
  if (flex.length) lines.push(`🔀 Flex: ${flex.join(', ')}`)

  return lines.join('\n') || 'No roster'
}

/**
 * Format team staff (managers, coaches)
 */
function formatTeamStaff(team: any): string {
  const lines: string[] = []

  // Managers
  const managers = team.managers || []
  if (managers.length) {
    const names = managers.map((m: any) => getPersonNameSync(m.person)).filter(Boolean)
    if (names.length) lines.push(`👔 Manager: ${names.join(', ')}`)
  }

  // Coaches
  const coaches = team.coaches || []
  if (coaches.length) {
    const names = coaches.map((c: any) => getPersonNameSync(c.person)).filter(Boolean)
    if (names.length) lines.push(`🎓 Coach: ${names.join(', ')}`)
  }

  return lines.join('\n')
}

/**
 * Format FaceIt competitive stats
 */
async function formatFaceitStats(team: any): Promise<string> {
  try {
    if (!team.faceitTeamId) return ''

    // Fetch FaceIt season data
    const payload = (await import('payload')).default
    const seasons = await payload.find({
      collection: 'faceit-seasons',
      where: {
        team: {
          equals: team.id,
        },
      },
      limit: 1,
      sort: '-createdAt',
    })

    if (!seasons.docs.length) return ''

    const season: any = seasons.docs[0]
    const wins = season.wins || 0
    const losses = season.losses || 0
    const division = season.division || 'Unranked'

    return `Division: ${division}\nRecord: ${wins}-${losses}`
  } catch (error) {
    return ''
  }
}

/**
 * Get person name from relationship
 */
async function getPersonName(personRef: any): Promise<string> {
  try {
    if (!personRef) return 'Unknown'

    // If already populated
    if (typeof personRef === 'object' && personRef.name) {
      return personRef.name
    }

    // If ID, fetch from database
    if (typeof personRef === 'string' || typeof personRef === 'number') {
      const payload = (await import('payload')).default
      const person = await payload.findByID({
        collection: 'people',
        id: personRef,
      })
      return person?.name || 'Unknown'
    }

    return 'Unknown'
  } catch (error) {
    return 'Unknown'
  }
}

/**
 * Synchronous version for already-populated data
 */
function getPersonNameSync(personRef: any): string {
  if (!personRef) return ''
  if (typeof personRef === 'object' && personRef.name) {
    return personRef.name
  }
  return ''
}

/**
 * Get region-based color for embed
 */
function getRegionColor(region: string | undefined): number {
  switch (region?.toLowerCase()) {
    case 'north america':
    case 'na':
      return 0x3498db // Blue
    case 'europe':
    case 'emea':
    case 'eu':
      return 0x2ecc71 // Green
    case 'asia':
    case 'apac':
      return 0xe74c3c // Red
    case 'oceania':
    case 'oce':
      return 0xf39c12 // Orange
    case 'south america':
    case 'sa':
      return 0x9b59b6 // Purple
    default:
      return 0x95a5a6 // Gray
  }
}

/**
 * Convert relative URL to absolute
 */
function getAbsoluteUrl(url: string): string {
  if (url.startsWith('http')) return url

  // TEMPORARY: Hardcoded for testing Discord logo display
  const baseUrl = 'https://elmt.gg'
  return `${baseUrl}${url}`
}
