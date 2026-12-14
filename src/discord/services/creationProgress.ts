import { createHash } from 'node:crypto'
import type { Payload } from 'payload'

export class CreationConflict extends Error {}

/** Call inside the operation's keyed lock. Record only IDs we created, never
 * adopt an existing role or channel just because its display name matches. */
export async function creationProgress(payload: Payload, key: string, plan: unknown) {
  const signature = createHash('sha256').update(JSON.stringify(plan)).digest('hex')
  const previous = await payload.kv.get<{ signature: string; ids: Record<string, string> }>(key)
  if (previous && previous.signature !== signature) {
    throw new CreationConflict('An incomplete setup has different settings. Resume with the original server, name and settings.')
  }
  const ids = { ...previous?.ids }
  return {
    ids,
    async step<T extends { id: string }>(
      label: string,
      lookup: (id: string) => Promise<T | null | undefined> | T | null | undefined,
      create: () => Promise<T>,
    ): Promise<T> {
      const id = ids[label]
      if (id) {
        const existing = await lookup(id)
        if (!existing) throw new CreationConflict(`Previously created ${label} (${id}) has changed or is missing. Review it in Discord.`)
        return existing
      }
      const item = await create()
      ids[label] = item.id
      try {
        await payload.kv.set(key, { signature, ids: { ...ids } })
      } catch {
        throw new CreationConflict(`Discord created ${label} (${item.id}), but saving progress failed. Review it before retrying.`)
      }
      return item
    },
    finish: async () => payload.kv.delete(key),
  }
}
