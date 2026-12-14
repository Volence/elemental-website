import { expect, it } from 'vitest'
import { getMatchStatus } from '@/utilities/getMatchStatus'
import { matchSearch } from '@/utilities/matchSearch'
import { ON_BROADCAST_SCHEDULE } from '@/utilities/productionCoverage'

it('keeps manually completed matches out of live broadcasts even in the first two hours', () => {
  expect(getMatchStatus(new Date(Date.now() - 60000), 'complete')).toBe('completed')
  expect(ON_BROADCAST_SCHEDULE).toContainEqual({ status: { not_in: ['complete', 'cancelled'] } })
  expect(ON_BROADCAST_SCHEDULE).toContainEqual({ 'productionWorkflow.isArchived': { not_equals: true } })
})

it('searches current and legacy team fields and only passes valid region and league enums', () => {
  expect(matchSearch('')).toEqual([])
  const or = matchSearch('Expert')[0].or
  expect(or).toContainEqual({ league: { in: ['Expert'] } })
  for (const field of ['team.name', 'team1Internal.name', 'team2Internal.name', 'team1External', 'team2External', 'opponent']) {
    expect(or).toContainEqual({ [field]: { contains: 'Expert' } })
  }
  expect(matchSearch('north america')[0].or).toContainEqual({ region: { in: ['NA'] } })
})
