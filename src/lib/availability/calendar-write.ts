import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import type { Payload } from 'payload'

// A calendar stores every player's response in one JSON field. Lock before
// reading it, on the same transaction as the Payload update, across all workers.
export async function withCalendarWrite<T>(
  payload: Payload,
  id: number,
  write: (req: { transactionID: string | number }) => Promise<T>,
  options: { legacy?: boolean; rememberRoleForTeam?: number } = {},
): Promise<T> {
  const db = payload.db
  const transactionID = await db.beginTransaction()
  if (transactionID == null) throw new Error('Calendar writes require a database transaction')
  try {
    const tx = db.sessions?.[transactionID]?.db as Pick<NodePgDatabase, 'execute'> | undefined
    if (!tx) throw new Error('Missing calendar transaction')
    if (options.rememberRoleForTeam) {
      // Two different weeks may also update the same team's default roles.
      await tx.execute(sql`SELECT id FROM teams WHERE id = ${options.rememberRoleForTeam} FOR UPDATE`)
    }
    const rows = await tx.execute(sql`SELECT id FROM discord_polls WHERE id = ${id} AND schedule_type = 'calendar' FOR UPDATE`)
    if (options.legacy && !rows.rows.length) {
      await tx.execute(sql`SELECT id FROM availability_calendars WHERE id = ${id} FOR UPDATE`)
    }
    const result = await write({ transactionID })
    await db.commitTransaction(transactionID)
    return result
  } catch (error) {
    await db.rollbackTransaction(transactionID)
    throw error
  }
}

export function calendarId(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  return /^[1-9]\d*$/.test(String(value)) && Number(value) <= 2147483647 ? Number(value) : null
}
