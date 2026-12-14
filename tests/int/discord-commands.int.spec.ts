import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { find, sync, client } = vi.hoisted(() => ({ find: vi.fn(), sync: vi.fn(), client: vi.fn() }))
vi.mock('payload', () => ({ getPayload: async () => ({ find }) }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/utilities/faceitSync', () => ({ syncTeamsByRegion: sync }))
vi.mock('@/discord/bot', () => ({ ensureDiscordClient: client }))

import { handleDailyResults } from '@/discord/commands/daily-results'
import { handleMatchesToday } from '@/discord/commands/matches-today'
import { handleMatchesPost } from '@/discord/commands/matches-post'
import { handleTeamHistory } from '@/discord/commands/team-history'
import { handleTeamMatches } from '@/discord/commands/team-matches'
import { handleTeamInfo } from '@/discord/commands/team-info'
import { handleCastingSheet } from '@/discord/commands/casting-sheet'
import { revalidateTeamsAfterChange } from '@/collections/Teams/hooks/revalidateTeams'
import { handleTeamAutocomplete } from '@/discord/utils/autocomplete'
import { handleCalendar, updateCalendarChannel } from '@/discord/commands/calendar'

function command(options: Record<string, string> = {}) {
  return {
    options: { getString: (key: string) => options[key], getFocused: () => options['team-name'] },
    deferReply: vi.fn(), deferred: true, editReply: vi.fn(), followUp: vi.fn(), respond: vi.fn(),
  } as any
}
const team = { id: 2, name: 'Blue Sky', slug: 'blue', active: true, roster: [{ role: 'support', person: { name: 'Rocket' } }],
  captain: [{ person: { name: 'Moss' } }], coCaptain: { name: 'Nubs' } }
const match = { date: '2026-12-14T03:00:00Z', league: 'Expert', team1Type: 'internal', team1Internal: { id: 1, name: 'Inferno' },
  team2Type: 'internal', team2Internal: team, opponent: 'stale name', score: { elmtScore: 3, opponentScore: 2 } }
const description = (cmd: any) => cmd.editReply.mock.calls[0][0].embeds[0].data.description
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T04:00:00Z'))
  find.mockImplementation(({ collection }) => ({ docs: collection === 'teams' ? [team] : [match] }))
})
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

describe('Discord command responses', () => {
  it('shows both captains and a working website link for typed team names', async () => {
    const cmd = command({ 'team-name': 'Blue Sky' })
    await handleTeamInfo(cmd)
    const result = cmd.editReply.mock.calls[0][0]
    expect(result.content).toContain('/teams/blue')
    expect(JSON.stringify(result.embeds)).toMatch(/Moss.*Nubs/)
  })
  it('autocompletes active teams by slug as well as name', async () => {
    find.mockResolvedValue({ docs: [team, { ...team, id: 5, name: 'Old', active: false, slug: 'blue-old' }] })
    const cmd = command({ 'team-name': ' blue ' })
    await handleTeamAutocomplete(cmd)
    expect(cmd.respond).toHaveBeenCalledWith([{ name: team.name, value: team.slug }])
  })
  it('refreshes team suggestions after an edit', async () => {
    const cmd = command({ 'team-name': 'blue' })
    await handleTeamAutocomplete(cmd)
    const renamed = { ...team, name: 'Blue Moon' }
    find.mockResolvedValue({ docs: [renamed] })
    await revalidateTeamsAfterChange({ doc: renamed } as any)
    await handleTeamAutocomplete(cmd)
    expect(cmd.respond).toHaveBeenLastCalledWith([{ name: renamed.name, value: team.slug }])
  })
  it('keeps the score beside the correct side when only the second team is internal', async () => {
    find.mockResolvedValue({ docs: [{ ...match, team1Type: 'external', team1External: 'Visitors', status: 'complete' }] })
    const cmd = command()
    await handleMatchesToday(cmd)
    expect(description(cmd)).toMatch(/Blue Sky.*Visitors.*3-2/)
  })
  it('uses both sides of the matchup for upcoming games and casting prep', async () => {
    for (const run of [handleTeamMatches, handleCastingSheet]) {
      const cmd = command({ 'team-name': 'blue' })
      await run(cmd)
      expect(JSON.stringify(find.mock.calls.at(-1)?.[0].where)).toContain('team2Internal')
      const reply = JSON.stringify(cmd.editReply.mock.calls[0][0].embeds)
      expect(reply).toContain('vs Inferno')
      expect(reply).not.toContain('stale name')
      if (run === handleCastingSheet) expect(reply).toContain('Rocket')
    }
  })
  it('counts draws, reverses internal away scores and never guesses a win from an opponent name', async () => {
    find.mockImplementation(({ collection }) => ({ docs: collection === 'teams' ? [team] :
      [match, { ...match, score: { elmtScore: 2, opponentScore: 2 } }, { ...match, score: null, title: 'Winter' }] }))
    const cmd = command({ 'team-name': 'blue', season: 'ALL' })
    await handleTeamHistory(cmd)
    expect(description(cmd)).toContain('0W - 1L - 1D')
    expect(description(cmd)).toContain('Lost** (2-3) vs Inferno')
    expect(description(cmd)).toContain('All Seasons')
  })
  it('waits for one shared regional refresh and reads the new scores once it finishes', async () => {
    let resolve!: (value: unknown) => void
    sync.mockImplementation(() => new Promise(done => { resolve = done }))
    const cmds = [command({ region: 'NA' }), command({ region: 'NA' })]
    const results = cmds.map(handleDailyResults)
    await vi.waitFor(() => expect(sync).toHaveBeenCalled())
    try {
      expect(sync).toHaveBeenCalledTimes(1)
      expect(find).not.toHaveBeenCalled()
    } finally {
      resolve([{ success: true }])
      await Promise.all(results)
    }
    expect(cmds[0].editReply.mock.calls[0][0].content).toContain('Inferno 3-2 Blue Sky')
  })
  it('marks cached results when the FACEIT refresh is incomplete', async () => {
    sync.mockResolvedValue([{ success: false }])
    const cmd = command({ region: 'NA' })
    await handleDailyResults(cmd)
    expect(cmd.editReply.mock.calls[0][0].content).toMatch(/saved scores/i)
  })
  it('uses the previous match day after UTC midnight and keeps large responses readable', async () => {
    find.mockResolvedValue({ docs: Array.from({ length: 55 }, (_, i) => ({ ...match, team2Type: 'external', team2External: 'A'.repeat(54) + i })) })
    for (const run of [handleMatchesToday, handleMatchesPost]) {
      const cmd = command({ region: 'NA' })
      await run(cmd)
      const where = find.mock.calls[0][0].where.and
      expect(where).toContainEqual({ date: { less_than: '2026-12-14T08:00:00.000Z' } })
      const replies = [...cmd.editReply.mock.calls, ...cmd.followUp.mock.calls].map(([r]) => r)
      if (run === handleMatchesToday) expect(replies[0].embeds[0].data.footer.text).toContain('December 13')
      expect(JSON.stringify(replies)).toContain('A'.repeat(54) + '54')
      for (const r of replies) {
        expect(r.content?.length ?? 0).toBeLessThanOrEqual(2000)
        for (const e of r.embeds ?? []) expect(e.toJSON().description.length).toBeLessThanOrEqual(4096)
      }
    }
  })
  it('does not edit other bot posts in the calendar channel, even for a large calendar', async () => {
    const edit = vi.fn(), send = vi.fn()
    const posts = [
      { author: { id: 'bot' }, embeds: [{ title: 'Another bot post' }], edit },
    ]
    const channel = { isTextBased: () => true, send, messages: { fetch: async () => posts } }
    client.mockResolvedValue({ user: { id: 'bot' }, channels: { fetch: async () => channel } })
    find.mockImplementation(({ collection }) => ({ docs: collection === 'matches' ? [] :
      Array.from({ length: 50 }, (_, i) => ({ title: 'A'.repeat(120) + i, eventType: 'faceit', dateStart: match.date })) }))
    await updateCalendarChannel()
    expect(edit).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledOnce()
    const editCalendar = vi.fn()
    posts.push({ author: { id: 'bot' }, embeds: send.mock.calls[0][0].embeds.map((e: any) => e.toJSON()), edit: editCalendar })
    await updateCalendarChannel()
    expect(editCalendar).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledOnce()
    expect(edit).not.toHaveBeenCalled()
    const cmd = command()
    await handleCalendar(cmd)
    for (const result of [send.mock.calls[0][0], cmd.editReply.mock.calls[0][0]]) {
      expect(result.embeds[0].toJSON().description.length).toBeLessThanOrEqual(4096)
      expect(result.embeds[0].data.description).toContain('/calendar')
    }
  })
})
