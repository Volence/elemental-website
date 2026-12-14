/** Compare what managers edit. Expanded people and scheduler-owned defaults can
 * change without changing a team membership, its order or its game role. */
export function teamField(key: string, value: any): unknown {
  const id = (v: any) => v?.id ?? v ?? null
  if (['coCaptain', 'currentFaceitLeague', 'logo'].includes(key)) return id(value)
  if (['roster', 'subs', 'manager', 'coaches', 'captain'].includes(key)) {
    return (value ?? []).map((row: any) => ({
      ...(row.id ? { id: row.id } : {}),
      person: id(row.person),
      ...(key === 'roster' ? { role: row.role ?? '' } : {}),
    }))
  }
  return value ?? null
}

type Entry = { person?: number | { id?: number } | null; lastScheduleRole?: string | null }
type Members = Partial<Record<'roster' | 'subs' | 'manager' | 'coaches' | 'captain', Entry[] | null>>
const personId = (row: Entry) => typeof row.person === 'object' ? row.person?.id : row.person

// The same person can be a coach, captain and player. Uniqueness applies
// within each staff list and across the two player lists together.
export function duplicateMembership(changes: Members, previous: Members = {}) {
  for (const keys of [['roster', 'subs'], ['manager'], ['coaches'], ['captain']] as const) {
    if (!keys.some(key => key in changes)) continue
    const counts = new Map<number, number>()
    const old = keys.flatMap(key => previous[key] ?? [])
    for (const key of keys) {
      for (const row of (key in changes ? changes[key] : previous[key]) ?? []) {
        const id = personId(row)
        if (!id) continue
        const count = (counts.get(id) ?? 0) + 1
        counts.set(id, count)
        // Existing duplicates shouldn't prevent a manager from fixing other rows.
        if (count > 1 && count > old.filter(entry => personId(entry) === id).length) {
          return keys.length === 2 ? 'Each player can appear only once across active players and substitutes.'
            : 'A person can only be listed once in each staff role.'
        }
      }
    }
  }
}

export function carryScheduleRoles(changes: Members, previous: Members) {
  const roles = new Map([...(previous.roster ?? []), ...(previous.subs ?? [])].map(row => [personId(row), row.lastScheduleRole]))
  for (const row of [...(changes.roster ?? []), ...(changes.subs ?? [])]) {
    const role = roles.get(personId(row))
    if (role) row.lastScheduleRole = role
  }
}
