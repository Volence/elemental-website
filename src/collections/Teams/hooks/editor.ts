import { isDeepStrictEqual } from 'node:util'
import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { APIError, type CollectionBeforeOperationHook, type CollectionBeforeValidateHook } from 'payload'
import { carryScheduleRoles, duplicateMembership, teamField } from '@/utilities/teamEditor'

// Payload starts the transaction before this hook and reads originalDoc after
// it. Use the same team lock as the calendar's remembered-role update.
export const lockTeamEdit: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation !== 'update' || !('id' in args) || !('data' in args) || !args.data || !('_editorBase' in args.data)) return
  const transaction = await req.transactionID
  const db = transaction != null && req.payload.db.sessions?.[transaction]?.db as Pick<NodePgDatabase, 'execute'> | undefined
  if (!db) throw new Error('Team edits require a transaction')
  await db.execute(sql`SELECT id FROM teams WHERE id = ${args.id} FOR UPDATE`)
}

export const checkTeamEdit: CollectionBeforeValidateHook = async ({ data, originalDoc, req }) => {
  if (!data) return
  const base = data._editorBase
  delete data._editorBase
  if (base && originalDoc) {
    for (const key of Object.keys(base)) {
      if (!Object.hasOwn(data, key)) continue
      if (!isDeepStrictEqual(teamField(key, originalDoc[key]), base[key])) {
        const field = key.replace(/([A-Z])/g, ' $1').toLowerCase()
        throw new APIError(`The ${field} changed since you opened this team. Your edits are still here. Review the latest team before saving.`, 409, undefined, true)
      }
    }
    carryScheduleRoles(data, originalDoc)
  }
  const message = duplicateMembership(data, originalDoc)
  if (message) throw new APIError(message, 400, undefined, true)

  // A filterOptions callback on every person loads a full profile per row,
  // including unchanged lists. Validate the submitted IDs together instead.
  const ids = new Set<number>()
  for (const field of ['manager', 'coaches', 'captain', 'roster', 'subs']) {
    for (const row of data[field] ?? []) {
      const id = Number(row?.person?.id ?? row?.person)
      if (!Number.isSafeInteger(id) || id <= 0) throw new APIError('Choose a valid team member.', 400, undefined, true)
      ids.add(id)
    }
  }
  if (ids.size) {
    const { totalDocs } = await req.payload.count({
      collection: 'people',
      where: { id: { in: [...ids] } },
      overrideAccess: false,
      req,
    })
    if (totalDocs !== ids.size) {
      throw new APIError('A selected team member is no longer available. Review the roster before saving.', 400, undefined, true)
    }
  }
  return data
}
