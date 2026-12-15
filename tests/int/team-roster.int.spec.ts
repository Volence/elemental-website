import { describe, expect, it, vi } from 'vitest'
import { checkTeamEdit } from '@/collections/Teams/hooks/editor'
import { carryScheduleRoles, duplicateMembership, teamField } from '@/utilities/teamEditor'

describe('team membership', () => {
  const player = { person: 8 }
  const expanded = { person: { id: 8 } }
  it('accepts staff who also play or hold another staff role', () => {
    expect(duplicateMembership({ roster: [player], coaches: [expanded], manager: [player] })).toBeUndefined()
    expect(duplicateMembership({ coaches: [player, expanded] })).toMatch(/staff role/)
  })

  it('checks the saved half of a partial update and accepts an actual transfer', () => {
    const previous = { subs: [player] }
    expect(duplicateMembership({ roster: [expanded] }, previous)).toMatch(/substitutes/)
    expect(duplicateMembership({ roster: [expanded], subs: [] }, previous)).toBeUndefined()
    expect(duplicateMembership({ roster: [expanded, player] })).toMatch(/substitutes/)
  })

  it('lets managers fix legacy duplicate rows gradually', () => {
    const previous = { roster: [player, player, player] }
    expect(duplicateMembership({ roster: [player, player] }, previous)).toBeUndefined()
    expect(duplicateMembership({ subs: [player] }, previous)).toMatch(/substitutes/)
  })

  it('keeps scheduling defaults with the right person across moves and reorders', () => {
    const changes = { roster: [{ person: 3 }, expanded], subs: [{ person: 4 }] }
    carryScheduleRoles(changes, {
      roster: [{ person: 4, lastScheduleRole: 'tank' }],
      subs: [{ person: 8, lastScheduleRole: 'flex' }],
    })
    expect(changes.roster).toEqual([{ person: 3 }, { ...expanded, lastScheduleRole: 'flex' }])
    expect(changes.subs).toEqual([{ person: 4, lastScheduleRole: 'tank' }])
  })

  it('compares role, order and identity without including profile or weekly scheduling data', () => {
    const snapshot = teamField('roster', [{ id: 'a', person: { id: 8, name: 'Rocket' }, role: 'tank', lastScheduleRole: 'ms' }])
    expect(snapshot).toEqual([{ id: 'a', person: 8, role: 'tank' }])
    expect(teamField('coCaptain', { id: 8, name: 'Rocket' })).toBe(8)
  })
})

describe('team membership validation on save', () => {
  it('checks everyone in a single query and counts a captain who plays just once', async () => {
    const count = vi.fn().mockResolvedValue({ totalDocs: 4 })
    const req = { payload: { count } }
    const data = {
      manager: [{ person: 1 }], coaches: [{ person: 2 }], captain: [{ person: 3 }],
      roster: [{ person: 3 }], subs: [{ person: 4 }],
    }
    await checkTeamEdit({ data, req } as never)
    expect(count).toHaveBeenCalledTimes(1)
    const lookup = count.mock.calls[0][0]
    expect(lookup.req).toBe(req)
    expect(lookup.collection).toBe('people')
    expect(lookup.where.id.in.sort()).toEqual([1, 2, 3, 4])
  })

  it('rejects missing people and skips checks on unrelated patches', async () => {
    const count = vi.fn().mockResolvedValue({ totalDocs: 0 })
    const req = { payload: { count } }
    await checkTeamEdit({ data: { name: 'New name' }, req } as never)
    expect(count).not.toHaveBeenCalled()
    const data = { roster: [{ person: 19, role: 'tank' }] }
    await expect(checkTeamEdit({ data, req } as never)).rejects.toMatchObject({ status: 400 })
  })
})
