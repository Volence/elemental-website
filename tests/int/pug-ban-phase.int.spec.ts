import { describe, it, expect } from 'vitest'
import { BAN_ORDER, getNextBanTeam, validateBan, applyBan, normalizeHeroRole } from '../../src/pug/banPhase'
import type { BanRecord } from '../../src/pug/types'

const heroRoles: Record<number, 'tank' | 'damage' | 'support'> = {
  1: 'tank', 2: 'tank',
  3: 'damage', 4: 'damage', 5: 'damage',
  6: 'support', 7: 'support',
}

describe('BAN_ORDER', () => {
  it('is [2, 1] (team 2 goes first)', () => {
    expect(BAN_ORDER).toEqual([2, 1])
  })
})

describe('validateBan', () => {
  it('allows a valid ban', () => {
    const bans: BanRecord[] = []
    expect(() => validateBan(3, 2, bans, heroRoles)).not.toThrow()
  })

  it('rejects banning a hero that is already banned', () => {
    const bans: BanRecord[] = [{ heroId: 3, team: 2, banNumber: 1 }]
    expect(() => validateBan(3, 1, bans, heroRoles)).toThrow(/already banned/)
  })

  it('rejects banning a second damage hero', () => {
    const bans: BanRecord[] = [
      { heroId: 3, team: 2, banNumber: 1 },
    ]
    expect(() => validateBan(5, 1, bans, heroRoles)).toThrow(/damage ban limit/)
  })
})

describe('getNextBanTeam', () => {
  it('returns 2 for banNumber 1', () => { expect(getNextBanTeam(1)).toBe(2) })
  it('returns 1 for banNumber 2', () => { expect(getNextBanTeam(2)).toBe(1) })
  it('returns null when both bans are done (banNumber 3)', () => { expect(getNextBanTeam(3)).toBeNull() })
})

describe('normalizeHeroRole', () => {
  it("reads the admin's old 'dps' value as damage so it shares the damage ban limit", () => {
    expect(normalizeHeroRole('dps')).toBe('damage')
    expect(normalizeHeroRole('damage')).toBe('damage')
    expect(normalizeHeroRole('tank')).toBe('tank')
    expect(normalizeHeroRole('support')).toBe('support')
    expect(normalizeHeroRole('healer')).toBeUndefined()
  })

  it('blocks a second damage ban when one of the two heroes was saved as dps', () => {
    const roles = { 10: normalizeHeroRole('dps')!, 11: normalizeHeroRole('damage')! }
    const bans: BanRecord[] = [{ heroId: 10, team: 2, banNumber: 1 }]
    expect(() => validateBan(11, 1, bans, roles)).toThrow(/ban limit/)
  })
})
