import { productionMatchFilter } from '@/utilities/productionEligibility'
import { describe, it, expect } from 'vitest'
import {
  buildSchedulePosts,
  formatStaffSchedule,
  formatPublicSchedule,
  splitAtBoundaries,
  schedulePostRelevantChange,
  scheduleMatchesWhere,
  scheduleDayStart,
  announceButtonLabel,
  formatStreamAnnouncement,
  postIsFromEarlierWeek,
  shouldStartNewWeek,
  snowflakeTime,
  type ScheduleMatch,
} from '@/utilities/productionSchedulePost'

describe('scheduleMatchesWhere', () => {
  it('uses Eastern midnight for the builder, including on DST change days', () => {
    expect(scheduleDayStart(new Date('2026-12-15T03:00Z')).toISOString()).toBe('2026-12-14T05:00:00.000Z')
    expect(scheduleDayStart(new Date('2026-03-08T12:00Z')).toISOString()).toBe('2026-03-08T05:00:00.000Z')
    expect(scheduleDayStart(new Date('2026-11-01T12:00Z')).toISOString()).toBe('2026-11-01T04:00:00.000Z')
    expect(scheduleDayStart(new Date('2026-12-17T12:00Z'), true).toISOString()).toBe('2026-12-14T05:00:00.000Z')
  })

  const since = new Date('2026-09-14T04:00:00.000Z')
  const criteria = [
    { date: { greater_than_equal: '2026-09-14T04:00:00.000Z' } },
    { 'productionWorkflow.includeInSchedule': { equals: true } },
    { 'productionWorkflow.coverageStatus': { in: ['partial', 'full'] } },
  ]
  it('only posts upcoming, checked, covered matches in the selection', () => {
    expect(scheduleMatchesWhere(since, [11, 12]).and).toEqual([
      productionMatchFilter(), ...criteria, { id: { in: [11, 12] } },
      { 'productionWorkflow.isArchived': { not_equals: true } },
      { status: { not_in: ['complete', 'cancelled'] } },
    ])
  })

  it('retains played matches on automatic edits only within the posted selection', () => {
    expect(scheduleMatchesWhere(since, [11, 12], true).and).toEqual([
      productionMatchFilter(scheduleDayStart()), ...criteria, { id: { in: [11, 12] } }, { status: { not_equals: 'cancelled' } },
    ])
  })
})

const observer = { id: 1, name: 'Obs One', discordId: '111111111111111111' }
const producer = { id: 2, name: 'Prod Two', discordId: null }
const caster = { id: 3, name: 'Cast Three', discordId: '333333333333333333' }
const observerTwo = { id: 4, name: 'Obs Four', discordId: '444444444444444444' }
const director = { id: 5, name: 'Dir Five', discordId: '555555555555555555' }

function match(overrides: Partial<ScheduleMatch> = {}): ScheduleMatch {
  return {
    id: 10,
    title: 'Dragon vs Rivals',
    date: '2026-09-08T00:00:00.000Z',
    opponent: 'Rivals',
    league: 'Faceit Season 10',
    region: 'NA',
    faceitLobby: 'https://www.faceit.com/en/ow2/room/abc',
    team1Type: 'internal',
    team1Internal: { name: 'Dragon', region: 'NA', rating: 'FACEIT Advanced' },
    productionWorkflow: {
      includeInSchedule: true,
      coverageStatus: 'full',
      assignedObservers: [observer],
      assignedProducers: [producer],
      assignedCasters: [{ user: caster }],
    },
    ...overrides,
  }
}

describe('formatStaffSchedule', () => {
  it('renders the staff post with Discord timestamps and real mentions', () => {
    const text = formatStaffSchedule([match()], { mentionStyle: 'discord' })
    expect(text).toContain('Schedule for the week!')
    expect(text).toContain('<t:1788825600:F>:')
    expect(text).toContain('ELMT Dragon vs Rivals')
    expect(text).toContain('FACEIT Lobby: https://www.faceit.com/en/ow2/room/abc')
    expect(text).toContain('Observer: <@111111111111111111>')
    // No Discord ID linked: fall back to the name so the post still reads
    expect(text).toContain('Producer: @Prod Two')
    expect(text).toContain('Casters: <@333333333333333333>')
  })

  it('lists every observer on one line', () => {
    const text = formatStaffSchedule(
      [match({ productionWorkflow: { includeInSchedule: true, assignedObservers: [observer, observerTwo] } })],
      { mentionStyle: 'preview' },
    )
    expect(text).toContain('Observers: @Obs One & @Obs Four')
  })

  it('adds a Director line only when one is assigned', () => {
    const withDirector = formatStaffSchedule(
      [match({ productionWorkflow: { includeInSchedule: true, assignedProducers: [producer], assignedDirectors: [director] } })],
      { mentionStyle: 'preview' },
    )
    expect(withDirector).toContain('Director: @Dir Five')
    // Director is optional, so an unstaffed match must not carry a TBD line for it.
    expect(formatStaffSchedule([match()], { mentionStyle: 'preview' })).not.toContain('Director')
  })

  it('uses plain @names in preview mode', () => {
    const text = formatStaffSchedule([match()], { mentionStyle: 'preview' })
    expect(text).toContain('Observer: @Obs One')
    expect(text).not.toContain('<@')
  })

  it('falls back to TBD for missing lobby and staff', () => {
    const text = formatStaffSchedule(
      [match({ faceitLobby: null, productionWorkflow: { includeInSchedule: true, coverageStatus: 'partial' } })],
      { mentionStyle: 'discord' },
    )
    expect(text).toContain('FACEIT Lobby: https://www.faceit.com/en/ow2/room/[TBD]')
    expect(text).toContain('Observer: TBD')
    expect(text).toContain('Producer: TBD')
    expect(text).toContain('Casters: TBD')
  })

  it('does not double the ELMT prefix', () => {
    const text = formatStaffSchedule([match({ team1Internal: { name: 'ELMT Dragon' } })], { mentionStyle: 'discord' })
    expect(text).toContain('ELMT Dragon vs Rivals')
    expect(text).not.toContain('ELMT ELMT')
  })

  it('says so when nothing is selected', () => {
    expect(formatStaffSchedule([], { mentionStyle: 'discord' })).toContain('No matches selected')
  })
})

describe('formatPublicSchedule', () => {
  it('renders region, division and league from the team', () => {
    const text = formatPublicSchedule([match()])
    expect(text).toContain("This Week's ELMT Broadcast Schedule")
    expect(text).toContain('## 🎮 **ELMT Dragon vs Rivals**')
    expect(text).toContain('🌐 NA / Advanced • Faceit Season 10')
    expect(text).toContain('🕐 <t:1788825600:F>')
    expect(text).toContain('🎬 Stream: https://twitch.tv/elmt_gg')
    expect(text).toContain('👁️ Observer: Obs One')
    expect(text).toContain('🎙️ Casters: Cast Three')
  })

  it('lists every observer and any director in the public post', () => {
    const text = formatPublicSchedule([match({
      productionWorkflow: {
        includeInSchedule: true,
        assignedObservers: [observer, observerTwo],
        assignedProducers: [producer],
        assignedDirectors: [director],
      },
    })])
    expect(text).toContain('Observers: Obs One & Obs Four')
    expect(text).toContain('Director: Dir Five')
  })

  it('never puts a Discord mention in the public post', () => {
    expect(formatPublicSchedule([match()])).not.toContain('<@')
  })

  it('replaces a tier name in the league field with the default league', () => {
    const text = formatPublicSchedule([match({ league: 'Advanced' })], { defaultLeague: 'Faceit Season 10' })
    expect(text).toContain('• Faceit Season 10')
  })

  it('reads numeric ratings as Open', () => {
    const text = formatPublicSchedule([match({ team1Internal: { name: 'Water', region: 'NA', rating: '3.5K' } })])
    expect(text).toContain('NA / Open')
  })
})

describe('splitAtBoundaries', () => {
  it('keeps everything in one message when it fits', () => {
    const out = splitAtBoundaries('Header\n\n', ['a', 'b', 'c'], '\n---\n', 2000)
    expect(out).toEqual(['Header\n\na\n---\nb\n---\nc'])
  })

  it('splits only between sections and keeps every message under the limit', () => {
    const section = 'x'.repeat(700)
    const out = splitAtBoundaries('H\n', [section, section, section, section], '\n', 2000)
    expect(out.length).toBe(2)
    for (const msg of out) expect(msg.length).toBeLessThanOrEqual(2000)
    expect(out[0].startsWith('H\n')).toBe(true)
    expect(out[1].startsWith('H\n')).toBe(false)
    // Sections are never cut in half
    for (const msg of out) expect(msg.split('x'.repeat(700)).length - 1).toBeGreaterThan(0)
  })
})

describe('schedulePostRelevantChange', () => {
  const base = match()
  it('ignores matches that are not and were not in the schedule', () => {
    const off = match({ productionWorkflow: { includeInSchedule: false, coverageStatus: 'full' } })
    expect(schedulePostRelevantChange(off, off)).toBe(false)
    expect(schedulePostRelevantChange(off, undefined)).toBe(false)
  })
  it('refreshes when a listed broadcast is archived or loses coverage', () => {
    for (const change of [{ isArchived: true }, { coverageStatus: 'none' }]) {
      expect(schedulePostRelevantChange(match({ productionWorkflow: { ...base.productionWorkflow, ...change } }), base)).toBe(true)
    }
  })
  it('fires when a match is added to or removed from the schedule', () => {
    const off = match({ productionWorkflow: { includeInSchedule: false, coverageStatus: 'full' } })
    expect(schedulePostRelevantChange(base, off)).toBe(true)
    expect(schedulePostRelevantChange(off, base)).toBe(true)
  })
  it('fires for a date, lobby, opponent, status or assignment change on a scheduled match', () => {
    expect(schedulePostRelevantChange(match({ date: '2026-09-09T00:00:00.000Z' }), base)).toBe(true)
    expect(schedulePostRelevantChange(match({ faceitLobby: 'https://x' }), base)).toBe(true)
    expect(schedulePostRelevantChange(match({ opponent: 'Other' }), base)).toBe(true)
    expect(schedulePostRelevantChange(match({ status: 'cancelled' } as any), base)).toBe(true)
    const reassigned = match({
      productionWorkflow: { ...base.productionWorkflow!, assignedProducers: [{ id: 9, name: 'New Prod' }] },
    })
    expect(schedulePostRelevantChange(reassigned, base)).toBe(true)
  })
  it('fires when the director changes', () => {
    const after = { ...base, productionWorkflow: { ...base.productionWorkflow!, assignedDirectors: [director] } }
    expect(schedulePostRelevantChange(base, after)).toBe(true)
  })

  it('stays quiet when only the populate depth differs, as on a FACEIT sync save', () => {
    const populated = match({ team1Type: 'internal', team1Internal: { id: 7, name: 'Fairy' } } as any)
    const bareId = match({ team1Type: 'internal', team1Internal: 7 } as any)
    expect(schedulePostRelevantChange(populated, bareId)).toBe(false)
    expect(schedulePostRelevantChange(match({ team2Type: 'internal', team2Internal: { id: 8, name: 'Dark' } } as any), match({ team2Type: 'internal', team2Internal: 8 } as any))).toBe(false)
  })

  it('fires when a side really changes', () => {
    const before = match({ team1Type: 'internal', team1Internal: 7 } as any)
    expect(schedulePostRelevantChange(match({ team1Type: 'internal', team1Internal: 9 } as any), before)).toBe(true)
  })

  it('stays quiet for unrelated edits on a scheduled match', () => {
    expect(schedulePostRelevantChange(match({ title: 'Renamed' }), base)).toBe(false)
    const sameIds = match({
      productionWorkflow: { ...base.productionWorkflow!, assignedProducers: [2] },
    })
    // Populated object vs bare id for the same person is not a change
    expect(schedulePostRelevantChange(sameIds, base)).toBe(false)
  })
})

describe('buildSchedulePosts', () => {
  it('returns chunked staff and public messages for the selected matches only', () => {
    const selected = match()
    const notSelected = match({ id: 11, productionWorkflow: { includeInSchedule: false, coverageStatus: 'full' } })
    const posts = buildSchedulePosts([selected, notSelected], { mentionStyle: 'discord' })
    expect(posts.staff.length).toBe(1)
    expect(posts.public.length).toBe(1)
    expect(posts.staff[0]).toContain('Dragon vs Rivals')
    expect(posts.matchIds).toEqual([10])
  })

  it('splits a long week across several messages', () => {
    const many = Array.from({ length: 12 }, (_, i) => match({ id: 100 + i, opponent: `Opponent ${i}` }))
    const posts = buildSchedulePosts(many, { mentionStyle: 'discord' })
    expect(posts.public.length).toBeGreaterThan(1)
    for (const msg of [...posts.staff, ...posts.public]) expect(msg.length).toBeLessThanOrEqual(2000)
  })
})

describe('staff post announce buttons', () => {
  it('records which matches land in each staff message', () => {
    const many = Array.from({ length: 12 }, (_, i) => match({ id: 100 + i, opponent: `Opponent ${i}` }))
    const posts = buildSchedulePosts(many, { mentionStyle: 'discord' })
    expect(posts.staffMatchIds.length).toBe(posts.staff.length)
    expect(posts.staffMatchIds.flat()).toEqual(many.map((m) => m.id))
    posts.staffMatchIds.forEach((ids, i) => {
      for (const id of ids) expect(posts.staff[i]).toContain(`Opponent ${id - 100}`)
    })
  })

  it('has no buttons on the empty post', () => {
    expect(buildSchedulePosts([], { mentionStyle: 'discord' }).staffMatchIds).toEqual([[]])
  })

  it('labels a button with both sides and keeps it under the Discord limit', () => {
    expect(announceButtonLabel(match())).toBe('📣 Dragon vs Rivals')
    const long = match({ opponent: 'x'.repeat(200) })
    expect(announceButtonLabel(long).length).toBeLessThanOrEqual(80)
  })
})

describe('formatStreamAnnouncement', () => {
  it('pings the role and names the match and stream', () => {
    expect(formatStreamAnnouncement(match(), 'https://www.twitch.tv/elmt_gg_2', '1443999024347746528')).toBe(
      "<@&1443999024347746528> We're LIVE with ELMT Dragon vs. Rivals on https://www.twitch.tv/elmt_gg_2",
    )
  })

  it('skips the ping when no role is set', () => {
    expect(formatStreamAnnouncement(match(), 'https://www.twitch.tv/elmt_gg', null)).toBe(
      "We're LIVE with ELMT Dragon vs. Rivals on https://www.twitch.tv/elmt_gg",
    )
  })
})

describe('weekly fresh post', () => {
  // 1546568286790090983 is the staff post made on Sunday 2026-09-07 17:10 UTC.
  const sept7Post = '1546568286790090983'
  // A snowflake for Monday 2026-09-14 15:00 UTC (11:00 Eastern).
  const snowflakeAt = (iso: string) => ((BigInt(Date.parse(iso)) - 1420070400000n) << 22n).toString()

  it('reads the creation time out of a Discord message id', () => {
    expect(snowflakeTime(sept7Post).toISOString()).toBe('2026-09-07T17:10:13.420Z')
  })

  it('knows a post from an earlier week', () => {
    expect(postIsFromEarlierWeek(sept7Post, new Date('2026-09-16T19:00:00Z'))).toBe(true)
    expect(postIsFromEarlierWeek(snowflakeAt('2026-09-14T15:00:00Z'), new Date('2026-09-16T19:00:00Z'))).toBe(false)
  })

  it('treats Sunday night Eastern as the end of the week, not the start of the next', () => {
    // Sunday 2026-09-13 23:30 Eastern is Monday 03:30 UTC.
    expect(postIsFromEarlierWeek(snowflakeAt('2026-09-14T03:30:00Z'), new Date('2026-09-14T15:00:00Z'))).toBe(true)
  })

  it('starts a new week from Monday 10:00 Eastern', () => {
    expect(shouldStartNewWeek(sept7Post, new Date('2026-09-14T13:59:00Z'))).toBe(false) // Mon 09:59 EDT
    expect(shouldStartNewWeek(sept7Post, new Date('2026-09-14T14:00:00Z'))).toBe(true) // Mon 10:00 EDT
    expect(shouldStartNewWeek(sept7Post, new Date('2026-09-16T19:00:00Z'))).toBe(true) // later in the week
  })

  it('does nothing once this week has its post, or when nothing was ever posted', () => {
    expect(shouldStartNewWeek(snowflakeAt('2026-09-14T14:00:05Z'), new Date('2026-09-16T19:00:00Z'))).toBe(false)
    expect(shouldStartNewWeek(null, new Date('2026-09-16T19:00:00Z'))).toBe(false)
  })
})

describe('name-only staff', () => {
  const withPlaceholders = match({
    productionWorkflow: {
      includeInSchedule: true,
      coverageStatus: 'full',
      assignedObservers: [observer],
      assignedProducers: [],
      assignedCasters: [{ user: caster }],
      placeholderStaff: [
        { role: 'producer', name: 'Stand In' },
        { role: 'caster', name: 'Guest Caster' },
        { role: 'director', name: '  ' },
      ],
    },
  })

  it('shows the typed name in the staff post without tagging anyone', () => {
    const text = formatStaffSchedule([withPlaceholders], { mentionStyle: 'discord' })
    expect(text).toContain('Producer: Stand In')
    expect(text).toContain('Casters: <@333333333333333333> & Guest Caster')
    expect(text).not.toContain('@Stand In')
    // A blank name is not a director
    expect(text).not.toContain('Director')
  })

  it('shows the typed name in the public post', () => {
    const text = formatPublicSchedule([withPlaceholders])
    expect(text).toContain('Producer: Stand In')
    expect(text).toContain('Casters: Cast Three & Guest Caster')
  })

  it('reposts when name-only staff change', () => {
    expect(schedulePostRelevantChange(withPlaceholders, match())).toBe(true)
  })
})

it('labels both ELMT sides once and does not brand external teams as ELMT', () => {
  const internal = match({ team2Type: 'internal', team2Internal: { name: 'ELMT' } })
  const external = match({ team1Type: 'external', team1External: 'Rival', team: { name: 'Old' }, team2Type: 'internal', team2Internal: { name: 'Lunar' } })
  expect(formatPublicSchedule([internal])).toContain('ELMT Dragon vs ELMT')
  expect(formatStaffSchedule([external], {mentionStyle: 'preview'})).toContain('Rival vs ELMT Lunar')
  expect(formatPublicSchedule([external])).not.toContain('ELMT Rival')
})
