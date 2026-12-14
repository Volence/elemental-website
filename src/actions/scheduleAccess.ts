import { authenticateWithAccess } from '@/utilities/apiAuth'
import { withKeyedLock } from '@/utilities/keyedLock'

type PublishResult = { success: boolean; error?: string }

/** Only schedule editors can send messages. Recheck the saved poll after waiting
 * for an earlier publish, so a second click reuses the message IDs it saved. */
export async function withScheduleAccess(pollId: number, publish: () => Promise<PublishResult>): Promise<PublishResult> {
  if (!Number.isSafeInteger(pollId) || pollId <= 0) return { success: false, error: 'Invalid schedule' }
  const auth = await authenticateWithAccess()
  if (!auth.success) return { success: false, error: 'Sign in to manage this schedule.' }
  const { payload, access } = auth.data
  return withKeyedLock(`schedule:${pollId}`, async () => {
    const poll = await payload.findByID({
      collection: 'discord-polls', id: pollId, depth: 0, select: { team: true }, disableErrors: true,
    })
    if (!poll || (!access.canManagePeople && !access.teamIds.has(poll.team))) {
      return { success: false, error: 'You cannot manage this schedule.' }
    }
    return publish()
  })
}
