import type { ChatInputCommandInteraction } from 'discord.js'
import { matchDay } from '../utils/matchCommands'
import { sendMatchPost } from './matches-post'

// Several people may request the same refresh. Keep it running if the reply
// deadline passes, so retrying shares that work instead of starting a second sync.
const refreshing = new Map<string, Promise<boolean>>()
function refresh(region: string) {
  const pending = refreshing.get(region)
  if (pending) return pending
  const work = import('../../utilities/faceitSync')
    .then(({ syncTeamsByRegion }) => syncTeamsByRegion(region))
    .then(results => results.every(r => r.success))
    .catch(error => { console.error('[daily-results] Sync failed:', error); return false })
    .finally(() => refreshing.delete(region))
  refreshing.set(region, work)
  return work
}

export async function handleDailyResults(interaction: ChatInputCommandInteraction) {
  await interaction.deferReply()
  const region = interaction.options.getString('region', true)
  const day = matchDay()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 45_000) })
  const fresh = await Promise.race([refresh(region), timeout]).finally(() => clearTimeout(timer))
  await sendMatchPost(interaction, region, day, true, fresh ? '' : '⚠️ FACEIT refresh incomplete. Showing saved scores.\n\n')
}
