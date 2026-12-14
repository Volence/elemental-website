'use server'

import { withScheduleAccess } from './scheduleAccess'
import { postScrimReminder } from '@/discord/handlers/post-scrim-reminder'

export async function postScrimReminderAction(
  pollId: number,
  dayDate: string,
  blockTime?: string,
  expectedLastUpdated?: string | null,
  blockId?: string,
): Promise<{ success: boolean; error?: string }> {
  return withScheduleAccess(pollId, () => postScrimReminder(pollId, dayDate, blockTime, expectedLastUpdated, blockId))
}
