import type { Payload } from 'payload'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type TextChannel, type ThreadChannel } from 'discord.js'
import { ensureDiscordClient, getDiscordClient } from '../bot'
import { parseMessageIds, syncScheduleMessages } from '../handlers/publish-schedule'
import { withKeyedLock } from '@/utilities/keyedLock'
import {
  announceButtonLabel,
  buildSchedulePosts,
  postIsMomentsOld,
  scheduleMatchesWhere,
  scheduleDayStart,
  nextBroadcastWeek,
  mondayKey,
  snowflakeTime,
  shouldStartNewWeek,
  type MentionStyle,
  type ScheduleMatch,
  type SchedulePosts,
} from '@/utilities/productionSchedulePost'

/**
 * The weekly production broadcast schedule, posted to Discord from the
 * Schedule Builder and kept current afterwards.
 *
 * State lives on the production-dashboard global: the two channel ids the
 * admin configures and the message ids of the current week's post. A save
 * on any match in the post (or the checkbox itself) schedules a debounced
 * refresh of the posted selection. Manual posts and the weekly rollover
 * can start a new selection.
 */

const GLOBAL_SLUG = 'production-dashboard' as const
const REFRESH_DEBOUNCE_MS = 8_000
/**
 * Everything that writes the post queues on this. Each writer reads the message ids it will edit,
 * so two running at once (a refresh and a lead pressing Post) both send and one copy is orphaned.
 */
const POST_LOCK = 'production-schedule-post'

export interface SchedulePostChannels {
  staff: string | null
  public: string | null
}

export interface SchedulePostState {
  week: string | null
  staffMessageIds: string[]
  publicMessageIds: string[]
  matchIds: number[]
  postedAt: string | null
  postedBy: string | null
}

export interface ScheduleBuild {
  posts: SchedulePosts
  matches: ScheduleMatch[]
  channels: SchedulePostChannels
  state: SchedulePostState
}

export function readState(global: any): SchedulePostState {
  const sp = global?.schedulePost ?? {}
  const staffMessageIds = parseMessageIds(sp.staffMessageIds)
  const publicMessageIds = parseMessageIds(sp.publicMessageIds)
  const firstId = staffMessageIds[0] ?? publicMessageIds[0]
  return {
    week: sp.week || (firstId && /^\d+$/.test(firstId) ? mondayKey(snowflakeTime(firstId)) : null),
    staffMessageIds,
    publicMessageIds,
    matchIds: parseMessageIds(sp.matchIds).map((s) => Number(s)).filter((n) => Number.isFinite(n)),
    postedAt: sp.postedAt ?? null,
    postedBy: sp.postedBy ?? null,
  }
}

export const STREAM_ANNOUNCE_PREFIX = 'stream_announce:'

/** Discord allows 5 rows of 5 buttons; a message never holds that many matches, but never exceed it. */
const MAX_BUTTONS = 25

/** One Announce button per match in the message, five to a row. */
export function announceRows(matchIds: number[], matches: ScheduleMatch[]): ActionRowBuilder<ButtonBuilder>[] {
  const byId = new Map(matches.map((m) => [m.id, m]))
  const buttons = matchIds
    .map((id) => byId.get(id))
    .filter((m): m is ScheduleMatch => !!m)
    .slice(0, MAX_BUTTONS)
    .map((m) =>
      new ButtonBuilder()
        .setCustomId(`${STREAM_ANNOUNCE_PREFIX}${m.id}`)
        .setLabel(announceButtonLabel(m))
        .setStyle(ButtonStyle.Secondary),
    )
  const rows: ActionRowBuilder<ButtonBuilder>[] = []
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)))
  }
  return rows
}

export function readChannels(global: any): SchedulePostChannels {
  return {
    staff: global?.scheduleStaffChannelId || null,
    public: global?.schedulePublicChannelId || null,
  }
}

async function readSchedule(payload: Payload) {
  const global = await payload.findGlobal({ slug: GLOBAL_SLUG, depth: 0, overrideAccess: true })
  return { state: readState(global), channels: readChannels(global) }
}

interface BuildOptions {
  schedule?: Awaited<ReturnType<typeof readSchedule>>
  matchIds?: number[]
  refreshing?: boolean
  now?: Date
  before?: Date
}

export async function buildProductionSchedule(
  payload: Payload,
  mentionStyle: MentionStyle,
  { schedule, matchIds, refreshing = false, now = new Date(), before }: BuildOptions = {},
): Promise<ScheduleBuild> {
  const { state, channels } = schedule ?? await readSchedule(payload)
  const ids = refreshing ? state.matchIds : matchIds
  const result = await payload.find({
    collection: 'matches',
    where: scheduleMatchesWhere(scheduleDayStart(now, refreshing), ids, refreshing, before),
    sort: 'date',
    limit: 100,
    depth: 2,
    overrideAccess: true,
  })
  const matches = result.docs as unknown as ScheduleMatch[]
  return {
    posts: buildSchedulePosts(matches, { mentionStyle }),
    matches,
    channels,
    state,
  }
}

async function fetchTextChannel(channelId: string): Promise<TextChannel | ThreadChannel> {
  const client = await ensureDiscordClient()
  if (!client) throw new Error('Discord bot is not connected')
  const channel = await client.channels.fetch(channelId).catch(() => null)
  if (!channel || !('send' in channel)) throw new Error(`Discord channel ${channelId} not found or not a text channel`)
  return channel as TextChannel | ThreadChannel
}

async function saveState(payload: Payload, state: SchedulePostState): Promise<void> {
  await payload.updateGlobal({
    slug: GLOBAL_SLUG,
    data: {
      schedulePost: {
        week: state.week,
        staffMessageIds: state.staffMessageIds.join(','),
        publicMessageIds: state.publicMessageIds.join(','),
        matchIds: state.matchIds.join(','),
        postedAt: state.postedAt,
        postedBy: state.postedBy,
      },
    } as any,
    overrideAccess: true,
  })
}

export interface PostScheduleArgs {
  /** 'update' edits the messages on record; 'new' posts fresh ones and leaves the old for reference. */
  mode: 'update' | 'new'
  matchIds?: number[]
  postedBy?: string | null
  week?: string
}

export interface PostScheduleResult {
  updated: boolean
  staffMessageIds: string[]
  publicMessageIds: string[]
  matchCount: number
}

export class ScheduleSelectionChanged extends Error {}

/**
 * Send or update both posts. Either channel may be unset, in which case that
 * post is skipped; at least one must be configured.
 */
export function postProductionSchedule(payload: Payload, args: PostScheduleArgs): Promise<PostScheduleResult> {
  return withKeyedLock(POST_LOCK, () => writeProductionSchedule(payload, args))
}

async function writeProductionSchedule(
  payload: Payload,
  { mode, postedBy, matchIds, week }: PostScheduleArgs,
  build?: ScheduleBuild,
): Promise<PostScheduleResult> {
  build ??= await buildProductionSchedule(payload, 'discord', { matchIds })
  if (week && build.matches.some(m => mondayKey(new Date(m.date)) !== week)) {
    throw new ScheduleSelectionChanged('A match moved outside the previewed week. Review the updated schedule.')
  }
  if (matchIds && (build.posts.matchIds.length !== matchIds.length || matchIds.some(id => !build.posts.matchIds.includes(id)))) {
    throw new ScheduleSelectionChanged('The selection has changed. Reload the Schedule Builder and review the matches before posting.')
  }
  if (!build.channels.staff && !build.channels.public) {
    throw new Error('No Discord channels configured for the broadcast schedule')
  }

  const { state } = build
  const firstId = state.staffMessageIds[0] ?? state.publicMessageIds[0]
  const targetWeek = week ?? mondayKey(new Date())
  const differentWeek = !!firstId && state.week !== targetWeek
  const replace = mode === 'new' || differentWeek
  // A new post leaves the old one in the channel, unless that one only went out moments ago
  // (a refresh that resent the post just before a lead pressed the button).
  const carried = (ids: string[]) => (replace && (differentWeek || !postIsMomentsOld(ids[0])) ? [] : ids)
  const updated = !replace && (state.staffMessageIds.length > 0 || state.publicMessageIds.length > 0)

  const post = {
    week: targetWeek,
    matchIds: build.posts.matchIds,
    postedAt: new Date().toISOString(),
    postedBy: postedBy ?? state.postedBy,
  }
  let staffIds: string[] = []
  if (build.channels.staff) {
    const channel = await fetchTextChannel(build.channels.staff)
    const staffMessages = build.posts.staff.map((content, i) => ({
      content,
      components: announceRows(build.posts.staffMatchIds[i] ?? [], build.matches),
    }))
    staffIds = await syncScheduleMessages(channel, carried(state.staffMessageIds), staffMessages, { replace })
    // Saved now: if the public post fails, the next run must not send these again.
    await saveState(payload, { ...post, staffMessageIds: staffIds, publicMessageIds: carried(state.publicMessageIds) })
  }

  let publicIds: string[] = []
  if (build.channels.public) {
    const channel = await fetchTextChannel(build.channels.public)
    publicIds = await syncScheduleMessages(channel, carried(state.publicMessageIds), build.posts.public, { replace })
  }

  await saveState(payload, {
    staffMessageIds: staffIds,
    publicMessageIds: publicIds,
    ...post,
  })

  return { updated, staffMessageIds: staffIds, publicMessageIds: publicIds, matchCount: build.posts.matchIds.length }
}

/**
 * Re-render the posted schedule after a match changed. No-op until a post
 * exists for the week. Safe to call often; the caller debounces.
 */
export async function refreshProductionSchedule(): Promise<void> {
  if (!getDiscordClient()) return
  const payload = await getPayload({ config: configPromise })
  await withKeyedLock(POST_LOCK, async () => {
    const schedule = await readSchedule(payload)
    const { state } = schedule
    const firstId = state.staffMessageIds[0] ?? state.publicMessageIds[0]
    if (!firstId || !state.week || state.week < mondayKey(new Date()) || state.matchIds.length === 0) return
    const monday = new Date(state.week + 'T12:00:00Z')
    const build = await buildProductionSchedule(payload, 'discord', {
      refreshing: true, schedule, now: monday, before: nextBroadcastWeek(monday),
    })
    const result = await writeProductionSchedule(payload, { mode: 'update', week: state.week }, build)
    console.log(`[ProductionSchedulePost] refreshed (${result.matchCount} matches)`)
  })
}

let refreshTimer: NodeJS.Timeout | null = null
let refreshRunning = false
let refreshQueued = false

/** Debounced refresh; bursts of match saves collapse into one Discord edit. */
export function scheduleProductionScheduleRefresh(reason: string): void {
  if (refreshTimer) clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    refreshTimer = null
    void runRefresh(reason)
  }, REFRESH_DEBOUNCE_MS)
}

async function runRefresh(reason: string): Promise<void> {
  if (refreshRunning) {
    refreshQueued = true
    return
  }
  refreshRunning = true
  try {
    await refreshProductionSchedule()
  } catch (err) {
    console.error(`[ProductionSchedulePost] refresh failed (${reason}):`, (err as Error).message)
  } finally {
    refreshRunning = false
    if (refreshQueued) {
      refreshQueued = false
      void runRefresh('queued')
    }
  }
}

/*
 * Weekly fresh post: from Monday 10:00 Eastern, a post left over from an earlier week is replaced
 * by new messages (as if a lead pressed Start a new week), so the schedule is the newest thing in
 * the announcements channel again. Only runs once someone has posted at least once, and waits
 * while no match is ticked for the new week rather than announcing an empty schedule.
 */

const WEEKLY_CHECK_INTERVAL_MS = 10 * 60 * 1000
let weeklyTimer: NodeJS.Timeout | null = null

export function startWeeklySchedulePost(): void {
  if (weeklyTimer) return
  weeklyTimer = setInterval(() => void runWeeklySchedulePostCheck(), WEEKLY_CHECK_INTERVAL_MS)
}

export function stopWeeklySchedulePost(): void {
  if (refreshTimer) clearTimeout(refreshTimer)
  refreshTimer = null
  refreshQueued = false
  if (weeklyTimer) {
    clearInterval(weeklyTimer)
    weeklyTimer = null
  }
}

export async function runWeeklySchedulePostCheck(now: Date = new Date()): Promise<void> {
  if (!getDiscordClient() || refreshRunning) return
  refreshRunning = true
  try {
    const payload = await getPayload({ config: configPromise })
    await withKeyedLock(POST_LOCK, async () => {
      const schedule = await readSchedule(payload)
      const { state } = schedule
      const firstId = state.staffMessageIds[0] ?? state.publicMessageIds[0]
      if (!shouldStartNewWeek(firstId, now, state.week)) return
      const build = await buildProductionSchedule(payload, 'discord', { now, schedule, before: nextBroadcastWeek(now) })
      if (build.posts.matchIds.length === 0) return
      const result = await writeProductionSchedule(payload, { mode: 'new', week: mondayKey(now), postedBy: 'Weekly auto-post' }, build)
      console.log(`[ProductionSchedulePost] new week posted (${result.matchCount} matches)`)
    })
  } catch (err) {
    console.error('[ProductionSchedulePost] weekly post failed:', (err as Error).message)
  } finally {
    refreshRunning = false
    if (refreshQueued) {
      refreshQueued = false
      void runRefresh('queued')
    }
  }
}
