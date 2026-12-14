import { beforeEach, expect, it, vi } from 'vitest'

const { find, first, many, join, leave, report } = vi.hoisted(() => ({
  find: vi.fn(), first: vi.fn(), many: vi.fn(), join: vi.fn(), leave: vi.fn(), report: vi.fn(),
}))
vi.mock('payload', () => ({ getPayload: async () => ({ find }) }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/lib/prisma', () => ({ default: {
  pugLobbyPlayer: { findFirst: first, findMany: many }, pugLobby: { findFirst: first, findMany: many },
} }))
vi.mock('@/pug', () => ({
  leaveLobby: leave, reportResult: report, joinLobby: join, getActiveBan: async () => null,
  findActiveLobbyForUser: async () => null, blocksNewLobby: () => false, createOpenLobby: vi.fn(),
}))
import { handlePugQueue } from '@/discord/commands/pug/queue'
import { handlePugLeave } from '@/discord/commands/pug/leave'
import { handlePugReport } from '@/discord/commands/pug/report'
import { handlePugStatus } from '@/discord/commands/pug/status'

const draft = { lobbyId: 1, team: 1, queuedRoles: ['main_support'], lobby: { id: 1, status: 'DRAFTING', lobbyNumber: 4 } }
const cmd = (customId = 'cancel') => {
  const awaitMessageComponent = vi.fn().mockResolvedValue({ customId, values: ['main_support'], deferUpdate: vi.fn() })
  return {
    user: { id: '101' }, deferReply: vi.fn(), editReply: vi.fn(), fetchReply: async () => ({ awaitMessageComponent }),
    options: { getString: (key: string) => key === 'region' ? 'na' : 'win' },
  } as any
}
beforeEach(() => {
  vi.resetAllMocks()
  find.mockResolvedValue({ docs: [{ id: 12, pugTiers: ['open'], pugBattleTag: 'User#101' }] })
  first.mockResolvedValue(draft)
})
it('requires explicit confirmation before cancelling a draft and applying a penalty', async () => {
  const cancel = cmd()
  await handlePugLeave(cancel)
  expect(leave).not.toHaveBeenCalled()
  expect(cancel.editReply.mock.calls[0][0].content).toMatch(/penalty/i)
  const yes = cmd('pug_leave_confirm')
  await handlePugLeave(yes)
  expect(leave).toHaveBeenCalledWith(1, 12, expect.objectContaining({ confirmDraft: true }))
})
it('does not start a new queue for an archived user or one missing a BattleTag', async () => {
  for (const extra of [{ isInactive: true }, { pugBattleTag: '' }]) {
    find.mockResolvedValue({ docs: [{ id: 12, pugTiers: ['open'], ...extra }] })
    const interaction = cmd()
    await handlePugQueue(interaction)
    expect(String(interaction.editReply.mock.calls[0][0])).toMatch(/account|BattleTag/)
  }
})
it('tries a second lobby when the requested role is full', async () => {
  many.mockResolvedValue([{ id: 1, lobbyNumber: 4 }, { id: 2, lobbyNumber: 9 }])
  join.mockRejectedValueOnce(new Error('No valid role assignment is possible with your selected roles - some role slots are full'))
  const interaction = cmd('pug_role_select')
  await handlePugQueue(interaction)
  expect(join).toHaveBeenCalledTimes(2)
  expect(interaction.editReply.mock.calls.at(-1)[0].content).toMatch(/#9.*Main Support/)
})
it('prefers a new lobby over a game awaiting confirmation', async () => {
  many.mockResolvedValue([{ ...draft, lobby: { status: 'REPORTING', pendingResult: { reportedBy: 9 } } }, draft])
  const interaction = cmd()
  await handlePugStatus(interaction)
  const embed = interaction.editReply.mock.calls[0][0].embeds[0].toJSON()
  expect(embed.title).toContain('#4')
  expect(embed.fields[0].value).toBe('Main Support')
})
it('lets a captain report if automatic reporting did not supply a result', async () => {
  first.mockImplementation(({ where }) => JSON.stringify(where).includes('REPORTING') ? draft : null)
  await handlePugReport(cmd())
  expect(report).toHaveBeenCalledWith(1, 12, 'team1')
})
