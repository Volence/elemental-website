'use client'

import { ProductionWeekFilter, useProductionWeek } from './ProductionWeekFilter'
import { useProductionMatches } from './useProductionMatches'
import { ErrorState } from '@/admin-kit'
import React, { useState, useEffect, useCallback } from 'react'
import { RotationLabel } from './StreamTrackerView'
import { useRotation } from './useRotation'
import { groupBySlot, localSlot, MatchName, useProductionNavigation } from './Workspace'
import { internalTeams, rotationStatus, waitRank } from '@/utilities/broadcastRotation'
import { weekLabel } from './ProductionWeekFilter'
import { Button, toast } from '@payloadcms/ui'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  ClipboardList,
  HelpCircle,
  Lock,
  Megaphone,
  Send,
  Settings,
} from 'lucide-react'
import { AdminModal, formatRelative } from '@/admin-kit'
import {
  formatStaffSchedule,
  formatPublicSchedule,
  type ScheduleMatch,
} from '@/utilities/productionSchedulePost'

type Match = ScheduleMatch & {
  title: string
  productionWorkflow?: ScheduleMatch['productionWorkflow'] & { coverageStatus: string }
}

interface PostInfo {
  channels: { staff: boolean; public: boolean }
  posted: {
    at: string | null
    by: string | null
    matchIds: number[]
    fromEarlierWeek?: boolean
  } | null
}

export function ScheduleBuilderView() {
  const {
    matches: upcoming,
    setMatches,
    loading,
    loadError,
    fetchMatches,
  } = useProductionMatches<Match>({ covered: true })
  const { week, setWeek, weeks, visible: matches } = useProductionWeek(upcoming, true)
  const [copiedInternal, setCopiedInternal] = useState(false)
  const [copiedPublic, setCopiedPublic] = useState(false)
  const [postInfo, setPostInfo] = useState<PostInfo | null>(null)
  const [postModalOpen, setPostModalOpen] = useState(false)
  const [pending, setPending] = useState<number[]>([])
  const [posting, setPosting] = useState<'update' | 'new' | null>(null)

  const fetchPostInfo = useCallback(async () => {
    try {
      const res = await fetch('/api/production/schedule-post', { credentials: 'include' })
      if (!res.ok) return
      const data = await res.json()
      setPostInfo({ channels: data.channels, posted: data.posted })
    } catch {
      // The preview still works without post state
    }
  }, [])

  useEffect(() => {
    fetchPostInfo()
  }, [fetchPostInfo])

  const toggleIncludeInSchedule = async (matchId: number, currentValue: boolean) => {
    setPending((ids) => [...ids, matchId])
    try {
      const match = matches.find((m) => m.id === matchId)
      if (!match) return

      // When adding to schedule, check if it's a tournament slot with missing info
      if (!currentValue && match.isTournamentSlot) {
        const hasTeam1 = match.team1Internal || match.team1External || match.team
        const hasTeam2 = match.team2Internal || match.team2External || match.opponent

        if (!hasTeam1 || !hasTeam2) {
          toast.error(
            'This slot is missing team info. Please fill in both teams before adding to schedule.',
          )
          return
        }
      }

      if (!currentValue && match.isTournamentSlot) {
        toast.info('Converting tournament slot to confirmed match')
      }

      const res = await fetch('/api/production/schedule-include', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ matchId, include: !currentValue, slotTime: match.date }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        if (res.status === 409) await fetchMatches()
        toast.error(body?.message || `Could not update the schedule (${res.status})`)
        return
      }

      // Refresh names and roles from the saved match before previewing a post.
      const updated = await res.json()
      setMatches((prev) => prev.map((m) => (m.id === matchId ? updated : m)))

      toast.success(!currentValue ? 'Added to schedule' : 'Removed from schedule')
    } catch (error) {
      console.error('Error updating match:', error)
      toast.error('Error updating match')
    } finally {
      setPending((ids) => ids.filter((id) => id !== matchId))
    }
  }

  const copyToClipboard = async (text: string, type: 'internal' | 'public') => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      toast.error('Could not access the clipboard. Select and copy the preview text instead.')
      return
    }
    if (type === 'internal') {
      setCopiedInternal(true)
      setTimeout(() => setCopiedInternal(false), 2000)
    } else {
      setCopiedPublic(true)
      setTimeout(() => setCopiedPublic(false), 2000)
    }
    toast.success('Copied to clipboard!')
  }

  const handlePost = async (mode: 'update' | 'new') => {
    setPosting(mode)
    try {
      const res = await fetch('/api/production/schedule-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode, matchIds, week }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409) {
        setPostModalOpen(false)
        toast.error('Selection changed. Review the refreshed matches before posting.')
        await Promise.all([fetchMatches(), fetchPostInfo()])
        return
      }
      if (!res.ok) throw new Error(data.message || 'Failed to post')
      toast.success(data.updated ? 'Discord schedule updated' : 'Schedule posted to Discord')
      setPostModalOpen(false)
      fetchPostInfo()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to post')
    } finally {
      setPosting(null)
    }
  }

  const matchIds = matches.filter((m) => m.productionWorkflow?.includeInSchedule).map((m) => m.id)
  const selectedCount = matchIds.length
  const outsideWeek =
    upcoming.filter((m) => m.productionWorkflow?.includeInSchedule).length - selectedCount
  const staffPreview = formatStaffSchedule(matches, { mentionStyle: 'preview' })
  const publicPreview = formatPublicSchedule(matches)
  const channelsConfigured = !!postInfo && (postInfo.channels.staff || postInfo.channels.public)
  // A post from an earlier week is not offered for updating: it sits under a week of other
  // messages, so this week's schedule goes out fresh (the bot also does this from Monday 10:00 ET).
  const hasPost = !!postInfo?.posted && !postInfo.posted.fromEarlierWeek

  const removed = hasPost
    ? postInfo!.posted!.matchIds.filter((id) => !matchIds.includes(id)).length
    : 0
  const { data, error, retry } = useRotation()
  const [rotation, setRotation] = useState('All teams')
  const [longest, setLongest] = useState(false)
  const [onlySelected, setOnlySelected] = useState(false)
  const [audience, setAudience] = useState<'internal' | 'public'>('internal')
  const { matchId, open, select } = useProductionNavigation()
  const focus = matchId
  const preview = audience === 'internal' ? staffPreview : publicPreview
  const copied = audience === 'internal' ? copiedInternal : copiedPublic
  const focusMatch = matches.find((m) => m.id === focus)

  // Filters only affect browsing. Posting and copying always use the entire selected week.
  const byTeam = new Map(data?.teams.map((t) => [t.id, t]))
  const planned = new Map<number, Match[]>()
  for (const m of upcoming) {
    if (!m.productionWorkflow?.includeInSchedule) continue
    for (const id of internalTeams(m, data?.peers)) {
      if (!planned.has(id)) planned.set(id, [])
      planned.get(id)!.push(m)
    }
  }
  const rows = matches
    .map((m) => {
      const teams = internalTeams(m, data?.peers).flatMap((id) => byTeam.get(id) ?? [])
      const rank = Math.max(-Infinity, ...teams.map(waitRank))
      return { m, teams, rank, date: m.date }
    })
    .filter(({ m, teams }) => {
      if (onlySelected && !m.productionWorkflow?.includeInSchedule) return false
      if (!data || rotation === 'All teams') return true
      return teams.some((t) => {
        const status = rotationStatus(t, data.now)
        if (rotation === 'Unplanned') return !planned.has(t.id)
        return rotation === 'Due or never'
          ? status === 'Due' || status === 'Never'
          : rotation === status
      })
    })
  if (longest) rows.sort((a, b) => b.rank - a.rank || Date.parse(a.date) - Date.parse(b.date))
  const hiddenCount =
    selectedCount - rows.filter((r) => r.m.productionWorkflow?.includeInSchedule).length
  const selected = matches.filter((m) => matchIds.includes(m.id))
  const partial = selected.filter((m) => m.productionWorkflow?.coverageStatus !== 'full').length
  const missing = selected.filter((m) => !m.faceitLobby).length
  const statusText = `${selectedCount} selected · ${selectedCount - partial} covered · ${partial} partial · ${missing} missing lobby`
  const renderRow = ({ m, teams }: (typeof rows)[number]) => {
    const checked = !!m.productionWorkflow?.includeInSchedule
    return (
      <label
        key={m.id}
        className={`schedule-builder__match pw-option ${checked ? 'is-picked' : ''}`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={pending.includes(m.id) || !!posting}
          onChange={() => toggleIncludeInSchedule(m.id, checked)}
        />
        <span className="pw-grow">
          <MatchName match={m} />
          <small>
            {longest && localSlot(m.date) + ' · '}
            <span
              className={m.productionWorkflow?.coverageStatus === 'full' ? 'pw-green' : 'pw-amber'}
            >
              {m.productionWorkflow?.coverageStatus === 'full' ? 'Covered' : 'Partial'}
            </span>{' '}
            · {m.region}
            {!m.faceitLobby ? ' · Missing lobby' : ''}
            {pending.includes(m.id) ? ' · Saving…' : ''}
          </small>
          {teams.map((t) => {
            const other = planned.get(t.id)?.find((x) => x.id !== m.id)
            return (
              other && (
                <small className="pw-accent" key={t.id}>
                  {t.name} also selected · {localSlot(other.date)}
                </small>
              )
            )
          })}
        </span>
        {data && teams.length > 0 && (
          <span className="pw-history-list">
            {teams.map((t) => (
              <RotationLabel key={t.id} team={t} now={data.now} showName={teams.length > 1} />
            ))}
          </span>
        )}
      </label>
    )
  }

  if (loadError)
    return <ErrorState message="Could not load upcoming matches." onRetry={fetchMatches} />
  if (loading) return <div className="production-dashboard__loading">Loading matches...</div>
  return (
    <div className="pw">
      <div className="pw-head">
        <h2>Schedule Builder</h2>
        <ProductionWeekFilter single week={week} weeks={weeks} setWeek={setWeek} />
        <button
          className="pw-primary"
          disabled={!selectedCount || !channelsConfigured || pending.length > 0 || !!posting}
          onClick={() => setPostModalOpen(true)}
        >
          <Send size={15} /> Review {hasPost ? 'update' : 'post'}
        </button>
      </div>
      <div className="pw-note">
        <strong>{statusText}</strong>
        {outsideWeek > 0 && <span> · {outsideWeek} selected in other weeks will be omitted.</span>}
        <div>
          {!postInfo
            ? 'Discord status unavailable. You can still copy a preview.'
            : !channelsConfigured
              ? 'An admin needs to configure Discord destinations in Settings.'
              : hasPost
                ? `Posted ${postInfo.posted?.at ? formatRelative(postInfo.posted.at) : ''}${postInfo.posted?.by ? ' by ' + postInfo.posted.by : ''}. Post again to add matches. Changes to published matches refresh automatically.`
                : postInfo.posted?.fromEarlierWeek
                  ? 'Last week’s post is still available. New posts start fresh.'
                  : 'No schedule posted this week.'}
        </div>
      </div>
      {focusMatch && (
        <div className="pw-tools">
          <strong>{focusMatch.title}</strong>
          <button
            disabled={pending.includes(focus) || !!posting}
            onClick={() =>
              toggleIncludeInSchedule(focus, !!focusMatch.productionWorkflow?.includeInSchedule)
            }
          >
            {focusMatch.productionWorkflow?.includeInSchedule
              ? 'Remove from schedule'
              : 'Add to schedule'}
          </button>
          <button onClick={() => select('')}>Dismiss</button>
        </div>
      )}
      {matchId > 0 && !focusMatch && (
        <div className="pw-note">
          This match is no longer eligible for this week.{' '}
          <button onClick={() => select('')}>Dismiss</button>
        </div>
      )}
      <div className="pw-split">
        <div className="pw-panel">
          <div className="pw-cap">
            <h3>Match list</h3>
            <div className="pw-seg">
              <button aria-pressed={!onlySelected} onClick={() => setOnlySelected(false)}>
                Eligible {matches.length}
              </button>
              <button
                aria-pressed={onlySelected}
                onClick={() => {
                  setOnlySelected(true)
                  setRotation('All teams')
                }}
              >
                Selected {selectedCount}
              </button>
            </div>
          </div>
          {error ? (
            <div className="pw-cap">
              Stream history unavailable <button onClick={retry}>Retry</button>
            </div>
          ) : (
            <div className="pw-cap">
              <select
                disabled={!data}
                aria-label="Filter by stream history"
                value={rotation}
                onChange={(e) => setRotation(e.target.value)}
              >
                {['All teams', 'Due or never', 'Aging', 'Recent', 'Unverified', 'Unplanned'].map(
                  (f) => (
                    <option key={f}>{f}</option>
                  ),
                )}
              </select>
              <button disabled={!data} aria-pressed={longest} onClick={() => setLongest(!longest)}>
                <ArrowDown size={14} />
                Longest wait
              </button>
              <details className="pw-menu">
                <summary>
                  Last aired <HelpCircle size={14} />
                </summary>
                <div>
                  Eastern dates. Recent means within 14 days, Aging means 15 to 30 days, and Due
                  means over 30 days. Never means no history. Unverified means a past selection
                  without a confirmed broadcast. For two ELMT teams the longest wait comes first.
                </div>
              </details>
            </div>
          )}
          {hiddenCount > 0 && (
            <div className="pw-cap">
              {hiddenCount} selected outside this filter{' '}
              <button onClick={() => setRotation('All teams')}>Clear filter</button>
            </div>
          )}
          <div className="pw-scroll">
            {!rows.length ? (
              <p className="pw-empty">
                {matches.length
                  ? 'No matches in this view.'
                  : 'Assign crew to make matches eligible.'}
              </p>
            ) : longest ? (
              rows.map(renderRow)
            ) : (
              groupBySlot(rows).map(([time, slot]) => (
                <React.Fragment key={time}>
                  <div className="pw-slot">{localSlot(time)}</div>
                  {slot.map(renderRow)}
                </React.Fragment>
              ))
            )}
          </div>
          <div className="pw-cap">
            <button className="pw-link" onClick={() => open('assignment')}>
              Assign crew <ArrowRight size={14} />
            </button>
            <button className="pw-link" onClick={() => open('streams')}>
              Stream tracker <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
        <div className="pw-panel">
          <div className="pw-cap">
            <h3>Discord preview</h3>
            <div className="pw-seg">
              <button
                aria-pressed={audience === 'internal'}
                onClick={() => setAudience('internal')}
              >
                <Lock size={14} />
                Staff
              </button>
              <button aria-pressed={audience === 'public'} onClick={() => setAudience('public')}>
                <Megaphone size={14} />
                Public
              </button>
            </div>
          </div>
          <div className="pw-cap">
            <small>
              {audience === 'internal'
                ? 'Linked staff will be mentioned'
                : 'Plain names, no staff pings'}
            </small>
            <button
              disabled={!selectedCount || !!pending.length}
              onClick={() => copyToClipboard(preview, audience)}
            >
              <ClipboardList size={14} />
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div
            tabIndex={0}
            aria-label={
              audience === 'internal' ? 'Staff schedule preview' : 'Public schedule preview'
            }
            className="pw-preview"
          >
            {preview.split(/(?:-{60,}|─{20,})/).map((part, index) => (
              <div key={index}>
                {part
                  .trim()
                  .split('\n')
                  .filter(Boolean)
                  .map((line, j) => {
                    const display = line
                      .replace(/<t:(\d+):F>/g, (_, seconds) =>
                        localSlot(new Date(Number(seconds) * 1000).toISOString()),
                      )
                      .replace(/^## /, '')
                      .replaceAll('**', '')
                    return line.includes(' vs ') ? (
                      <h3 key={j}>{display}</h3>
                    ) : (
                      <div key={j} className={line.includes('<t:') ? 'pw-accent' : ''}>
                        {display}
                      </div>
                    )
                  })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <AdminModal
        open={postModalOpen}
        onClose={() => !posting && setPostModalOpen(false)}
        title="Post broadcast schedule to Discord"
        icon={<Send size={16} />}
        size="sm"
        footer={
          <div className="schedule-builder__post-actions">
            <Button
              buttonStyle="secondary"
              onClick={() => setPostModalOpen(false)}
              disabled={!!posting}
            >
              Cancel
            </Button>
            {hasPost && (
              <Button
                buttonStyle="secondary"
                onClick={() => handlePost('new')}
                disabled={!!posting}
              >
                {posting === 'new' ? 'Posting...' : 'Start a new post'}
              </Button>
            )}
            <Button
              buttonStyle="primary"
              onClick={() => handlePost(hasPost ? 'update' : 'new')}
              disabled={!!posting}
            >
              {posting === 'update'
                ? 'Updating...'
                : posting === 'new' && !hasPost
                  ? 'Posting...'
                  : hasPost
                    ? 'Update current post'
                    : postInfo?.posted?.fromEarlierWeek
                      ? 'Post selected week'
                      : 'Post now'}
            </Button>
          </div>
        }
      >
        <strong>{weekLabel(week)} ET</strong>
        <p>{statusText}</p>
        <ul>
          {selected.map((m) => (
            <li key={m.id}>
              {m.title} · {localSlot(m.date)}
            </li>
          ))}
        </ul>
        <p>
          {selectedCount} {selectedCount === 1 ? 'match' : 'matches'} will go to{' '}
          {[
            postInfo?.channels.staff && 'the staff channel',
            postInfo?.channels.public && 'the announcements channel',
          ]
            .filter(Boolean)
            .join(' and ')}
          . Staff names in the internal post become real pings for anyone with a linked Discord
          account.
        </p>
        {removed > 0 && (
          <p>
            Updating the current post will remove {removed} {removed === 1 ? 'match' : 'matches'}{' '}
            from it. Start a new post to keep the original intact.
          </p>
        )}
        {hasPost ? (
          <p>
            <strong>Update current post</strong> edits the messages already in Discord.{' '}
            <strong>Start a new post</strong> leaves them alone and posts fresh messages, which the
            schedule then follows from here on.
          </p>
        ) : (
          <p>
            After the first post, changes to these matches update the Discord messages
            automatically.
          </p>
        )}
        <p className="schedule-builder__post-hint">
          <Settings size={12} /> Channels are configured by an admin in the Settings tab.
        </p>
      </AdminModal>
    </div>
  )
}
