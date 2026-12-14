import type { Team } from '@/payload-types'
import { retiredFromProduction } from '@/utilities/productionEligibility'
import { invalidateTeamChoices } from '@/discord/utils/teamChoices'
import { revalidateTag } from 'next/cache'
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

/** Drops the cached `getAllTeams()` result (tag `teams`) whenever a team changes. */
function revalidateTeamsTag(): void {
  invalidateTeamChoices()
  try {
    revalidateTag('teams')
  } catch {
    // Called outside a Next request (scripts, Discord bot): nothing to invalidate.
  }
}

export const revalidateTeamsAfterChange: CollectionAfterChangeHook<Team> = async ({
  doc,
  previousDoc,
  operation,
}) => {
  revalidateTeamsTag()
  // A team edit does not run the match hooks. Update existing posts with the
  // remaining selection, without creating a new post or changing match data.
  if (
    operation === 'update' &&
    previousDoc &&
    !retiredFromProduction(previousDoc) &&
    retiredFromProduction(doc)
  ) {
    try {
      const { scheduleProductionScheduleRefresh } =
        await import('@/discord/services/productionSchedulePost')
      scheduleProductionScheduleRefresh(`team ${doc.id} inactive`)
      const { scheduleCalendarChannelRefresh } = await import('@/discord/commands/calendar')
      scheduleCalendarChannelRefresh()
    } catch (error) {
      console.error('Could not queue the production schedule refresh after team retirement', error)
    }
  }
  return doc
}

export const revalidateTeamsAfterDelete: CollectionAfterDeleteHook = ({ doc }) => {
  revalidateTeamsTag()
  return doc
}
