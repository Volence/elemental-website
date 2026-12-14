import { describe, expect, it } from 'vitest'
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
