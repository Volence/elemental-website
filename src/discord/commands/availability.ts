import { slotTimestamp } from '@/lib/availability/slot-time'
import { hasResponded } from '@/lib/availability/merge-response'
import { nowInTimezone } from '@/utilities/socialMediaDigest'
import { dateFromKey, weekBounds, nextWeekBounds, toDateKey } from '@/utilities/weeklyCalendars'
import { withOrgPrefix } from '@/utilities/teamName'
import type { ChatInputCommandInteraction } from 'discord.js'
import { EmbedBuilder } from 'discord.js'
import { releaseDayLabel } from '@/utilities/scheduleReleaseDay'

/**
 * /availability command
 * Posts the link to the team's schedule page so players can fill in availability.
 * Calendars are auto-created on the team's release day (default Friday), so
 * this just finds the active one.
 */
export async function handleAvailability(
  interaction: ChatInputCommandInteraction,
  linkOnly = false,
): Promise<void> {
  await interaction.deferReply()

  try {
    const { getPayload } = await import('payload')
    const configPromise = await import('@/payload.config')
    const payload = await getPayload({ config: configPromise.default })

    const resolvedChannel =
      interaction.channel ??
      (await interaction.client.channels.fetch(interaction.channelId).catch(() => null))

    const threadId = resolvedChannel?.isThread() ? resolvedChannel.id : undefined

    let team: any = null
    if (threadId) {
      const teams = await payload.find({
        collection: 'teams',
        where: {
          and: [
            { 'discordThreads.availabilityThreadId': { equals: threadId } },
            { active: { equals: true } },
          ],
        },
        limit: 2,
        depth: 0,
      })
      if (teams.docs.length > 1) {
        await interaction.editReply({ content: 'Multiple teams use this availability thread. Ask a manager to check the thread IDs in Teams.' })
        return
      }
      if (teams.docs.length > 0) {
        team = teams.docs[0]
      }
    }

    if (!team) {
      await interaction.editReply({
        content:
          "Could not detect a team for this thread. Make sure this is posted in a team's availability thread.",
      })
      return
    }

    const siteUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'https://elmt.gg'
    const teamSlug = team.slug || team.name?.toLowerCase().replace(/[^\w\s-]/g, '').replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '')
    const calendarUrl = `${siteUrl}/schedule/${teamSlug}?tab=availability`

    const timezone = team.scheduleTimezone || 'America/New_York'
    const local = nowInTimezone(timezone)
    const { monday, mondayStr: monStr, sundayStr: sunStr } = weekBounds(dateFromKey(local.dateKey))
    const { mondayStr: nextMonStr, sundayStr: nextSunStr } = nextWeekBounds(monday)

    const openWeek = async (start: string, end: string) => {
      const result = await payload.find({
        collection: 'discord-polls',
        where: { and: [
          { team: { equals: team.id } },
          { scheduleType: { equals: 'calendar' } },
          { status: { equals: 'active' } },
          { 'dateRange.start': { less_than_equal: end } },
          { 'dateRange.end': { greater_than_equal: start } },
        ] },
        limit: 1, sort: '-createdAt', depth: 0,
      })
      return result.docs[0]
    }
    const calendar = await openWeek(nextMonStr, nextSunStr) ?? await openWeek(monStr, sunStr)

    if (!calendar) {
      await interaction.editReply({
        content: `No active availability calendar found for **${team.name}**. One will be created automatically on ${releaseDayLabel(team.nextWeekReleaseDay)}, or a manager can create one from the website.\n\n${calendarUrl}`,
      })
      return
    }

    if (linkOnly) {
      const { buildAvailabilityEmbed } = await import('../services/calendarRelease')
      await interaction.editReply({ embeds: [buildAvailabilityEmbed(team, calendar)] })
      return
    }

    const cal = calendar as any
    const responseCount = (cal.responses || []).filter(hasResponded).length
    const startDate = dateFromKey(cal.dateRange.start)
    const endDate = dateFromKey(cal.dateRange.end)
    const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
    const blocks = cal.timeSlots?.length ? cal.timeSlots : (team.scheduleBlocks || [])
    const slotTimestamps = blocks.map((block: any) => {
      const unix = slotTimestamp(toDateKey(startDate), block.startTime, cal.timezone || timezone)
      return unix === null ? block.label || block.startTime : `<t:${unix}:t>`
    }).join(' / ') || 'See the availability calendar'

    const embed = new EmbedBuilder()
      .setTitle(`📅 ${cal.pollName || 'Availability'}`)
      .setDescription(
        `Fill in your availability for **${fmt(startDate)} - ${fmt(endDate)}**.\n\n` +
        `🕐 **Time Slots:** ${slotTimestamps}\n\n` +
        `👉 **[Click here to fill in your availability](${calendarUrl})**`
      )
      .setColor(0x00e5ff)
      .setFooter({ text: `${withOrgPrefix(team.name)} - Responses: ${responseCount}` })
      .setTimestamp()

    await interaction.editReply({ embeds: [embed] })
  } catch (error) {
    console.error('[/availability] Error:', error)
    await interaction.editReply({
      content: 'Could not load the availability calendar. Try again or ask your manager to check the team settings.',
    })
  }
}
