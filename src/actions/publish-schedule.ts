'use server'

import { withScheduleAccess } from './scheduleAccess'
import { publishScheduleToDiscord } from '@/discord/handlers/publish-schedule'

export async function publishScheduleAction(pollId: number, expectedLastUpdated?: string | null): Promise<{ success: boolean; error?: string }> {
  return withScheduleAccess(pollId, () => publishScheduleToDiscord(pollId, expectedLastUpdated))
}
