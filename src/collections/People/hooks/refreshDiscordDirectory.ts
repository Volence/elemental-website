import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

// A title edit can move every team card down a slot. Coalesce bulk staff edits
// and read after the People transaction has committed.
let timer: ReturnType<typeof setTimeout> | undefined
function queueDirectoryRefresh() {
  if (!process.env.DISCORD_CARDS_CHANNEL) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(async () => {
    timer = undefined
    try {
      const { refreshStaffCards } = await import('@/discord/services/teamCards')
      await refreshStaffCards()
    } catch (error) {
      console.error('[Discord] Staff directory refresh failed:', error)
    }
  }, 2000)
}

export const refreshDiscordStaff: CollectionAfterChangeHook = ({ doc, previousDoc }) => {
  if ((doc.titles?.length || previousDoc?.titles?.length) &&
    (doc.name !== previousDoc?.name || doc.isInactive !== previousDoc?.isInactive ||
      JSON.stringify(doc.titles) !== JSON.stringify(previousDoc?.titles))) {
    queueDirectoryRefresh()
  }
  return doc
}

export const removeDiscordStaff: CollectionAfterDeleteHook = ({ doc }) => {
  if (doc.titles?.length) queueDirectoryRefresh()
  return doc
}
