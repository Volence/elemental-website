import type { AutocompleteInteraction } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

import { teamChoices, type Choice } from './teamChoices'

async function loadTeams(): Promise<Choice[]> {
  const payload = await getPayload({ config: configPromise })
  const { docs } = await payload.find({
    collection: 'teams', sort: 'name', depth: 0, pagination: false,
    select: { name: true, slug: true, active: true },
    where: { active: { equals: true } },
  })
  return docs.filter(team => team.active !== false && team.name).map(team => ({
    name: team.name.slice(0, 100), value: team.slug || team.name,
  })).filter(choice => choice.value.length <= 100)
}

export async function handleTeamAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  const search = interaction.options.getFocused().trim().toLowerCase()
  let choices: Choice[] = []
  try {
    choices = (await teamChoices(loadTeams)).filter(team =>
      team.name.toLowerCase().includes(search) || team.value.toLowerCase().includes(search),
    ).slice(0, 25)
  } catch (error) {
    console.error('Could not load team suggestions:', error)
  }
  try {
    await interaction.respond(choices)
  } catch (error) {
    console.warn('Could not return team suggestions:', error)
  }
}
