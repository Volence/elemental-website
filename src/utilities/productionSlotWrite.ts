import { productionMatchFilter } from '@/utilities/productionEligibility'
import type { Payload } from 'payload'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import type { Match } from '@/payload-types'
import { scheduleDayStart } from './productionSchedulePost'

export class SlotConflict extends Error {
  readonly status = 409
  constructor(message = 'This time slot changed. Review the updated matches and try again.') {
    super(message)
  }
}

// Signups are replicated on each match. Lock the whole slot in a stable order
// before reading its lists so assignment, withdrawal and schedule edits agree.
export async function withProductionSlot<T>(
  payload: Payload,
  matchIds: number[],
  slotTime: unknown,
  work: (matches: Match[], req: { transactionID: string | number }) => Promise<T>,
): Promise<T> {
  // Older single-match clients supply only the ID.
  if (slotTime === undefined) {
    const anchor = await payload.findByID({ collection: 'matches', id: matchIds[0], depth: 0, disableErrors: true })
    if (anchor?.status !== 'scheduled' || anchor.productionWorkflow?.isArchived) throw new SlotConflict()
    slotTime = anchor.date
  }
  if (typeof slotTime !== 'string' || !Number.isFinite(Date.parse(slotTime)) || new Date(slotTime) < scheduleDayStart()) {
    throw new SlotConflict()
  }
  const db = payload.db
  const transactionID = await db.beginTransaction()
  if (transactionID == null) throw new Error('Production writes require a transaction')
  const req = { transactionID }
  try {
    const tx = db.sessions?.[transactionID]?.db as Pick<NodePgDatabase, 'execute'> | undefined
    if (!tx) throw new Error('Missing production transaction')
    const locked = await tx.execute<{ id: number }>(sql`
      SELECT id FROM matches WHERE date = ${new Date(slotTime).toISOString()}::timestamptz
        AND status = 'scheduled' AND production_workflow_is_archived IS NOT TRUE
      ORDER BY id FOR UPDATE
    `)
    const ids = locked.rows.map(row => row.id)
    if (!matchIds.every(id => ids.includes(id))) throw new SlotConflict()
    const { docs } = await payload.find({
      collection: 'matches', where: { and: [{ id: { in: ids } }, productionMatchFilter()] }, sort: 'id', depth: 0,
      pagination: false, req,
    })
    // A retired team sharing this time must neither block another team's
    // signup nor receive its volunteers. Reject a stale selection explicitly.
    const eligible = new Set(docs.map(doc => doc.id))
    if (!matchIds.every(id => eligible.has(id))) throw new SlotConflict()
    const result = await work(docs, req)
    await db.commitTransaction(transactionID)
    return result
  } catch (error) {
    await db.rollbackTransaction(transactionID)
    throw error
  }
}
