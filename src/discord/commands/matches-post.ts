import type { ChatInputCommandInteraction } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { byDivision, matchDay, pages, displaySides } from '../utils/matchCommands'

export async function sendMatchPost(
  interaction: ChatInputCommandInteraction,
  region: string,
  day: ReturnType<typeof matchDay>,
  results: boolean,
  warning = '',
) {
  const payload = await getPayload({ config: configPromise })
  const matches = await payload.find({
    collection: 'matches',
    where: { and: [
      ...day.where,
      results ? { status: { equals: 'complete' } } : { status: { not_equals: 'cancelled' } },
      { region: { equals: region } },
    ] },
    pagination: false, sort: 'date', depth: 1,
  })
  if (!matches.docs.length) {
    await interaction.editReply({ content: warning + (results
      ? `No completed ${region} matches for today yet.`
      : `No ${region} matches scheduled for today.`) })
    return
  }

  const header = `ELMT ${region} GAME DAY${results ? ' RESULTS' : ''}!\n\n`
  const limit = 2000 - header.length - warning.length
  const sections: string[] = []
  for (const [division, games] of byDivision(matches.docs)) {
    const lines = games.map(match => {
      const { team, team1Name, team2Name } = displaySides(match)
      const a = match.score?.elmtScore
      const b = match.score?.opponentScore
      let middle = 'vs'
      if (results && a != null && b != null) {
        middle = a + b === 1 ? (a > b ? 'W' : 'L') : `${a}-${b}`
      }
      return `${team?.discordEmoji || ''}${team1Name} ${middle} ${team2Name}`
    })
    const heading = `**${division}**\n`
    for (const page of pages(lines, limit - heading.length, '\n')) sections.push(heading + page)
  }
  const messages = pages(sections, limit)
  for (const [index, body] of messages.entries()) {
    const options = { content: (index ? '' : warning) + header + body, allowedMentions: { parse: [] } }
    if (!index) await interaction.editReply(options)
    else await interaction.followUp(options)
  }
}

export async function handleMatchesPost(interaction: ChatInputCommandInteraction) {
  await interaction.deferReply()
  await sendMatchPost(interaction, interaction.options.getString('region', true), matchDay(), false)
}
