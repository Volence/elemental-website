import { getDiscordClient } from '../bot'
import { serviceHealth } from '../serviceHealth'

let keepAliveInterval: NodeJS.Timeout | null = null
let firstCheck: NodeJS.Timeout | null = null
let isRunning = false

const KEEP_ALIVE_INTERVAL_MS = 2 * 60 * 60 * 1000

export function startThreadKeepAlive(): void {
  if (keepAliveInterval) return
  firstCheck = setTimeout(runKeepAlive, 30_000)
  keepAliveInterval = setInterval(runKeepAlive, KEEP_ALIVE_INTERVAL_MS)
}

export function stopThreadKeepAlive(): void {
  if (firstCheck) clearTimeout(firstCheck)
  if (keepAliveInterval) clearInterval(keepAliveInterval)
  firstCheck = keepAliveInterval = null
}

export async function runKeepAlive(): Promise<void> {
  const client = getDiscordClient()
  if (!client || isRunning) return
  const start = Date.now()
  isRunning = true
  try {
    const { getPayload } = await import('payload')
    const configPromise = await import('@/payload.config')
    const payload = await getPayload({ config: configPromise.default })
    const watched = await payload.find({
      collection: 'watched-threads',
      where: { status: { equals: 'active' } },
      pagination: false, depth: 0,
    })
    let updated = 0, failed = 0, missing = 0, locked = 0
    for (const doc of watched.docs) {
      if (getDiscordClient() !== client) return
      try {
        const thread = await client.channels.fetch(doc.threadId, { force: true })
        if (!thread?.isThread()) throw new Error('Could not verify thread')
        if (thread.locked) {
          locked++
          continue
        }
        if (thread.archived) await thread.setArchived(false)
        else if (thread.manageable) {
          await thread.setAutoArchiveDuration(thread.autoArchiveDuration === 10080 ? 4320 : 10080)
        } else throw new Error('Cannot manage thread')

        await payload.update({
          collection: 'watched-threads', id: doc.id,
          data: {
            lastKeptAliveAt: new Date().toISOString(),
            keepAliveCount: (doc.keepAliveCount || 0) + 1, threadName: thread.name,
          },
        })
        updated++
      } catch (error) {
        // Discord Unknown Channel. Missing Access, rate limits, and network
        // failures are recoverable and must leave the watch active.
        if ((error as { code?: number })?.code === 10003) {
          await payload.update({ collection: 'watched-threads', id: doc.id, data: { status: 'deleted' } })
          missing++
        } else {
          failed++
          console.error(`[ThreadKeepAlive] ${doc.threadId}:`, (error as Error).message)
        }
      }
    }
    serviceHealth.record('thread-keepalive', failed === 0,
      `${updated} updated, ${missing} missing, ${locked} locked, ${failed} errors`, Date.now() - start)
  } catch (err) {
    serviceHealth.record('thread-keepalive', false, (err as Error).message, Date.now() - start)
  } finally {
    isRunning = false
  }
}
