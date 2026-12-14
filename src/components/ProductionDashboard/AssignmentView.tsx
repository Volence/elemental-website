'use client'

import { ProductionWeekFilter, useProductionWeek } from './ProductionWeekFilter'
import { computeCoverageStatus } from '@/utilities/productionCoverage'
import { useProductionMatches } from './useProductionMatches'
import { Coverage, MatchName, groupBySlot, localSlot, useProductionNavigation } from './Workspace'
import { ErrorState } from '@/admin-kit'
import React, { useState, createContext, useContext } from 'react'
import { toast } from '@payloadcms/ui'
import {
  CheckCircle,
  ArrowRight,
  Search,
  X,
  Eye,
  Clapperboard,
  Focus,
  Mic,
  Plus,
  Users,
} from 'lucide-react'
import { slotSignups, assignedElsewhere, type SlotSignups } from '@/utilities/productionSignups'

interface User {
  id: number
  name?: string
  email?: string
}

interface CasterSignup {
  user: User | number
  style?: string | null
}

interface Match extends Pick<
  import('@/payload-types').Match,
  'team' | 'team1Internal' | 'team2Internal'
> {
  id: number
  title: string
  matchType: string
  team1Type?: 'internal' | 'external'
  team1External?: string
  team2Type?: 'internal' | 'external'
  team2External?: string
  isTournamentSlot?: boolean
  opponent: string
  date: string
  region: string
  league: string
  faceitLobby?: string
  productionWorkflow?: {
    includeInSchedule?: boolean
    priority: string
    coverageStatus: string
    observerSignups?: (User | number)[]
    producerSignups?: (User | number)[]
    casterSignups?: CasterSignup[]
    assignedObservers?: (User | number)[]
    assignedProducers?: (User | number)[]
    assignedDirectors?: (User | number)[]
    assignedCasters?: CasterSignup[]
    placeholderStaff?: Placeholder[]
    dateChanged?: boolean
    previousDate?: string
  }
}

/** Every production role is a list. Director has no signup list of its own - it draws from the
 * producer signups, because producer and director are both off-game jobs. */
type RoleKey = 'observer' | 'producer' | 'director' | 'caster'

type AssignFn = (matchId: number, role: RoleKey, userId: number, style?: string | null) => void
type UnassignFn = (matchId: number, role: RoleKey, userId: number) => void

/** Name-only staff: someone working the match who could not sign up. Never tagged in posts. */
interface Placeholder {
  id?: string
  role: RoleKey
  name: string
}

interface PlaceholderActions {
  add: (matchId: number, role: RoleKey, name: string) => Promise<boolean>
  remove: (matchId: number, placeholderId: string) => void
}

const PlaceholderContext = createContext<PlaceholderActions | null>(null)

// ─── Utility functions ───

const getUserId = (user: User | number | null | undefined): number | null => {
  if (!user) return null
  return typeof user === 'number' ? user : user.id
}

const assignedIds = (list: (User | number)[] | null | undefined): number[] =>
  (list ?? []).map(getUserId).filter((id): id is number => id !== null)

const getUserName = (user: User | number | null | undefined): string => {
  if (!user) return '-'
  if (typeof user === 'number') return `User #${user}`
  return user.name || user.email || 'Unknown'
}

/** "ELMT Stellar vs ThreeTwoOne" -> "Stellar", for the short "on ..." hint. */
const shortMatchLabel = (title: string): string =>
  title
    .replace(/^ELMT\s+/, '')
    .split(' vs ')[0]
    .trim() || title

// ─── Compact Role Row ───

function RoleRow({
  matchId,
  roleName,
  roleKey,
  roleIcon,
  minSlots,
  signups,
  assigned,
  placeholders = [],
  blockedIds = [],
  busyElsewhere,
  onAssign,
  onUnassign,
}: {
  matchId: number
  /** Name-only staff in this role. */
  placeholders?: Placeholder[]
  roleName: string
  roleKey: RoleKey
  roleIcon: React.ReactNode
  /** How many this role needs for full coverage. There is no maximum - a match can carry as
   * many observers as sign up - so the count reads "2/2" only as a target, never as a cap. */
  minSlots: number
  signups: (User | number)[] | CasterSignup[]
  assigned: (User | number)[] | CasterSignup[]
  /** People who cannot take this role on this match because they already hold the paired one
   * (producer and director run at the same time, so nobody may hold both). */
  blockedIds?: number[]
  /** People already working another match in this time slot, with that match's title. They stay
   * clickable - the lead decides - but are marked so nobody is double-booked by accident. */
  busyElsewhere?: Map<number, string>
  onAssign: AssignFn
  onUnassign: UnassignFn
}) {
  const isCaster = roleKey === 'caster'
  const assignedList: { user: User | number | null; style?: string | null }[] = isCaster
    ? ((assigned as CasterSignup[]) || []).map((c) => ({ user: c.user, style: c.style }))
    : ((assigned as (User | number)[]) || []).map((u) => ({ user: u }))
  const slotsFilled = assignedList.length + placeholders.length
  const placeholderActions = useContext(PlaceholderContext)
  const [addingName, setAddingName] = useState<string | null>(null)

  const submitPlaceholder = async () => {
    const name = addingName?.trim()
    if (!name || !placeholderActions) return
    if (await placeholderActions.add(matchId, roleKey, name)) setAddingName(null)
  }

  return (
    <div className="assignment-v2__role-row">
      <div className="assignment-v2__role-label">
        {roleIcon}
        <span>{roleName}</span>
        <span
          className={`assignment-v2__slot-count ${slotsFilled >= minSlots ? 'assignment-v2__slot-count--full' : ''}`}
        >
          {minSlots === 0 && !slotsFilled
            ? 'Optional'
            : slotsFilled >= minSlots
              ? slotsFilled
              : `${slotsFilled}/${minSlots}`}
        </span>
      </div>

      <div className="assignment-v2__role-people">
        {/* Assigned */}
        {assignedList.map((item, idx) => {
          const userId = getUserId(item.user)
          return (
            <span
              key={`a-${idx}`}
              className="assignment-v2__person-pill assignment-v2__person-pill--assigned"
            >
              <CheckCircle size={10} />
              {getUserName(item.user)}
              {item.style && <em>({item.style})</em>}
              <button
                onClick={() => userId !== null && onUnassign(matchId, roleKey, userId)}
                className="assignment-v2__person-remove"
                title="Unassign"
              >
                <X size={10} />
              </button>
            </span>
          )
        })}

        {/* Name-only staff (could not sign up) */}
        {placeholders.map((ph, idx) => (
          <span
            key={`p-${ph.id ?? idx}`}
            className="assignment-v2__person-pill assignment-v2__person-pill--assigned assignment-v2__person-pill--placeholder"
            title="Name only - shown in the schedule post, not tagged"
          >
            <CheckCircle size={10} />
            {ph.name}
            <em>(name only)</em>
            <button
              onClick={() => ph.id && placeholderActions?.remove(matchId, ph.id)}
              className="assignment-v2__person-remove"
              title="Remove"
            >
              <X size={10} />
            </button>
          </span>
        ))}

        {/* Available (not yet assigned) */}
        {signups.map((signup, idx) => {
          const user = isCaster ? (signup as CasterSignup).user : signup
          const userId = getUserId(user as User | number)
          const name = getUserName(user as User | number)
          const style = isCaster ? (signup as CasterSignup).style : undefined
          const isAlreadyAssigned = assignedList.some((a) => getUserId(a.user) === userId)
          if (isAlreadyAssigned) return null
          // Hidden rather than disabled: a producer is not a candidate for director at all.
          if (userId !== null && blockedIds.includes(userId)) return null
          const busyOn = userId !== null ? busyElsewhere?.get(userId) : undefined

          return (
            <button
              key={`s-${idx}`}
              onClick={() => {
                if (!userId) return
                if (
                  busyOn &&
                  !window.confirm(
                    `${name} is already assigned to ${busyOn} at this time. Assign them to both matches?`,
                  )
                )
                  return
                onAssign(matchId, roleKey, userId, style)
              }}
              className={`assignment-v2__person-pill assignment-v2__person-pill--available${busyOn ? ' assignment-v2__person-pill--busy' : ''}`}
              title={busyOn ? `Assign ${name} (already on ${busyOn})` : `Assign ${name}`}
            >
              {name}
              {style && <em>({style})</em>}
              {busyOn && <em>· on {shortMatchLabel(busyOn)}</em>}
            </button>
          )
        })}

        {signups.length === 0 && slotsFilled === 0 && addingName === null && (
          <span className="assignment-v2__no-signups">No signups</span>
        )}

        {placeholderActions &&
          (addingName === null ? (
            <button
              onClick={() => setAddingName('')}
              className="assignment-v2__person-pill assignment-v2__person-pill--add"
              title={`Add someone by name who could not sign up as ${roleName.toLowerCase()} - they are not tagged in the post`}
            >
              <Plus size={10} /> Name
            </button>
          ) : (
            <span className="assignment-v2__placeholder-input">
              <input
                autoFocus
                value={addingName}
                maxLength={80}
                placeholder="Name (not tagged)"
                aria-label={`${roleName} name, not tagged`}
                onChange={(e) => setAddingName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitPlaceholder()
                  if (e.key === 'Escape') setAddingName(null)
                }}
              />
              <button
                onClick={() => void submitPlaceholder()}
                disabled={!addingName.trim()}
                title="Add"
              >
                <CheckCircle size={12} />
              </button>
              <button onClick={() => setAddingName(null)} title="Cancel">
                <X size={12} />
              </button>
            </span>
          ))}
      </div>
    </div>
  )
}

const placeholdersFor = (
  pw: NonNullable<Match['productionWorkflow']>,
  role: RoleKey,
): Placeholder[] => (pw.placeholderStaff ?? []).filter((p) => p.role === role)

// ─── Match Card (compact) ───

function MatchCard({
  match,
  signups,
  busyElsewhere,
  onAssign,
  onUnassign,
}: {
  match: Match
  /** The time slot's signups: a signup covers every match at that time, so each match offers them all. */
  signups: SlotSignups<User | number>
  busyElsewhere: Map<number, string>
  onAssign: AssignFn
  onUnassign: UnassignFn
}) {
  const pw = match.productionWorkflow || ({} as NonNullable<Match['productionWorkflow']>)
  const totalSignups = new Set(
    assignedIds([
      ...signups.observers,
      ...signups.producers,
      ...signups.casters.map((c) => c.user),
    ]),
  ).size
  const coverage = computeCoverageStatus(pw)
  const isFullyCovered = coverage === 'full'

  return (
    <div
      className={`assignment-v2__match ${isFullyCovered ? 'assignment-v2__match--covered' : ''}`}
    >
      <div className="assignment-v2__match-header">
        <span className="assignment-v2__match-title">{match.title}</span>
        {match.region && <span className="assignment-v2__match-region">{match.region}</span>}
        {totalSignups > 0 && (
          <span
            className={`assignment-v2__signup-count assignment-v2__signup-count--${totalSignups >= 4 ? 'full' : 'partial'}`}
          >
            <Users size={10} /> {totalSignups}
          </span>
        )}
        <a
          href={`/admin/collections/matches/${match.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="assignment-v2__edit-link"
        >
          Edit →
        </a>
      </div>

      <div className="assignment-v2__roles">
        <RoleRow
          matchId={match.id}
          roleName="Observer"
          roleKey="observer"
          roleIcon={<Eye size={12} />}
          minSlots={1}
          signups={signups.observers}
          assigned={pw.assignedObservers || []}
          placeholders={placeholdersFor(pw, 'observer')}
          busyElsewhere={busyElsewhere}
          onAssign={onAssign}
          onUnassign={onUnassign}
        />
        <RoleRow
          matchId={match.id}
          roleName="Producer"
          roleKey="producer"
          roleIcon={<Clapperboard size={12} />}
          minSlots={1}
          signups={signups.producers}
          assigned={pw.assignedProducers || []}
          placeholders={placeholdersFor(pw, 'producer')}
          blockedIds={assignedIds(pw.assignedDirectors)}
          busyElsewhere={busyElsewhere}
          onAssign={onAssign}
          onUnassign={onUnassign}
        />
        <RoleRow
          matchId={match.id}
          roleName="Director"
          roleKey="director"
          roleIcon={<Focus size={12} />}
          minSlots={0}
          signups={signups.producers}
          assigned={pw.assignedDirectors || []}
          placeholders={placeholdersFor(pw, 'director')}
          blockedIds={assignedIds(pw.assignedProducers)}
          busyElsewhere={busyElsewhere}
          onAssign={onAssign}
          onUnassign={onUnassign}
        />
        <RoleRow
          matchId={match.id}
          roleName="Casters"
          roleKey="caster"
          roleIcon={<Mic size={12} />}
          minSlots={2}
          signups={signups.casters as CasterSignup[]}
          assigned={pw.assignedCasters || []}
          placeholders={placeholdersFor(pw, 'caster')}
          busyElsewhere={busyElsewhere}
          onAssign={onAssign}
          onUnassign={onUnassign}
        />
      </div>
    </div>
  )
}

// ─── Main AssignmentView ───

export function AssignmentView() {
  const { matches, setMatches, loading, loadError, fetchMatches } = useProductionMatches<Match>()
  const { week, weeks, setWeek, visible } = useProductionWeek(matches)
  const { matchId, select, open } = useProductionNavigation()
  const [mode, setMode] = useState('All')
  const [query, setQuery] = useState('')
  const timeFor = (id: number) => matches.find((m) => m.id === id)?.date

  /**
   * One role change on one match. The server reads the match fresh and changes only that role's
   * list, so signups that arrived after this page loaded are kept.
   */
  const changeAssignment = async (
    action: 'assign' | 'unassign',
    matchId: number,
    role: RoleKey,
    userId: number,
    style?: string | null,
  ) => {
    try {
      const response = await fetch('/api/production/assignment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, matchId, role, userId, style, slotTime: timeFor(matchId) }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 409) await fetchMatches()
        toast.error(
          data.message || (action === 'assign' ? 'Failed to assign staff' : 'Failed to unassign'),
        )
        return
      }
      setMatches((prev) => prev.map((m) => (m.id === matchId ? data : m)))
      toast.success(action === 'assign' ? 'Staff assigned!' : 'Staff unassigned!')
    } catch (error) {
      console.error(`Error (${action}) staff:`, error)
      toast.error(action === 'assign' ? 'Error assigning staff' : 'Error unassigning staff')
    }
  }

  /** Add or remove name-only staff. Same route and fresh-read rule as assigning a person. */
  const changePlaceholder = async (
    body: Record<string, unknown>,
    matchId: number,
  ): Promise<boolean> => {
    try {
      const response = await fetch('/api/production/assignment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, matchId, slotTime: timeFor(matchId) }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 409) await fetchMatches()
        toast.error(data.message || 'Failed to update name-only staff')
        return false
      }
      setMatches((prev) => prev.map((m) => (m.id === matchId ? data : m)))
      return true
    } catch (error) {
      console.error('Error updating name-only staff:', error)
      toast.error('Error updating name-only staff')
      return false
    }
  }

  const placeholderActions: PlaceholderActions = {
    add: (matchId, role, name) =>
      changePlaceholder({ action: 'add-placeholder', role, name }, matchId),
    remove: (matchId, placeholderId) => {
      void changePlaceholder({ action: 'remove-placeholder', placeholderId }, matchId)
    },
  }

  const assignStaff: AssignFn = (matchId, role, userId, style) =>
    changeAssignment('assign', matchId, role, userId, style)
  const unassignStaff: UnassignFn = (matchId, role, userId) =>
    changeAssignment('unassign', matchId, role, userId)

  if (loadError)
    return <ErrorState message="Could not load upcoming matches." onRetry={fetchMatches} />
  if (loading) {
    return <div className="production-dashboard__loading">Loading matches...</div>
  }

  // Group matches by time
  const matchGroupsMap = new Map<string, Match[]>()
  visible.forEach((match) => {
    const dt = new Date(match.date).toISOString()
    if (!matchGroupsMap.has(dt)) matchGroupsMap.set(dt, [])
    matchGroupsMap.get(dt)!.push(match)
  })

  const coverage = (m: Match) => computeCoverageStatus(m.productionWorkflow ?? {})
  const filtered = visible.filter(
    (m) =>
      (mode === 'All' ||
        (mode === 'Needs crew'
          ? coverage(m) !== 'full'
          : m.productionWorkflow?.includeInSchedule)) &&
      (m.title ?? '').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const selected = filtered.find((m) => m.id === matchId) ?? filtered[0]
  const slot = selected && matchGroupsMap.get(new Date(selected.date).toISOString())
  const count = visible.filter(
    (m) => m.productionWorkflow?.includeInSchedule && coverage(m) !== 'none',
  ).length
  return (
    <PlaceholderContext.Provider value={placeholderActions}>
      <div className="assignment-v2 pw">
        <div className="pw-head">
          <h2>Crew assignments</h2>
          <ProductionWeekFilter week={week} weeks={weeks} setWeek={setWeek} />
          <button
            className="pw-primary"
            onClick={() =>
              open('schedule', selected && coverage(selected) !== 'none' ? selected : undefined)
            }
          >
            Schedule {week ? '(' + count + ')' : ''} <ArrowRight size={15} />
          </button>
        </div>
        <div className="pw-split pw-assign">
          <div className="pw-panel">
            <div className="pw-cap">
              <label className="pw-search">
                <Search size={15} />
                <input
                  aria-label="Search matches"
                  type="search"
                  placeholder="Search matches"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <div className="pw-seg">
                {['All', 'Needs crew', 'Selected'].map((t) => (
                  <button key={t} aria-pressed={mode === t} onClick={() => setMode(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div className="pw-scroll">
              {groupBySlot(filtered).map(([time, list]) => (
                <React.Fragment key={time}>
                  <div className="pw-slot">{localSlot(time)}</div>
                  {list.map((m) => (
                    <button
                      key={m.id}
                      className={`pw-option ${selected === m ? 'is-picked' : ''}`}
                      aria-pressed={selected === m}
                      onClick={() => select(String(m.id))}
                    >
                      <span className="pw-grow">
                        <MatchName match={m} />
                        <small>
                          {m.productionWorkflow?.includeInSchedule ? 'Selected · ' : ''}
                          {m.region} · {m.league}
                        </small>
                      </span>
                      <Coverage status={coverage(m)} />
                    </button>
                  ))}
                </React.Fragment>
              ))}
              {!filtered.length && <p className="pw-empty">No matches in this view.</p>}
            </div>
          </div>
          {selected && slot && (
            <div className="pw-panel">
              <div className="pw-cap">
                <strong>{localSlot(selected.date)}</strong>
                {selected.productionWorkflow?.dateChanged && (
                  <span className="pw-amber">Rescheduled</span>
                )}
                <Coverage status={coverage(selected)} />
              </div>
              <div className="pw-note">
                {slot.length} {slot.length === 1 ? 'match' : 'matches'} in this time slot. Choose a
                volunteer to assign them. A director is optional.
              </div>
              <MatchCard
                key={selected.id}
                match={selected}
                signups={slotSignups<User | number>(slot)}
                busyElsewhere={assignedElsewhere<User | number>(slot, selected.id)}
                onAssign={assignStaff}
                onUnassign={unassignStaff}
              />
              <div className="pw-cap">
                <button className="pw-link" onClick={() => open('signups', selected)}>
                  View signups <ArrowRight size={14} />
                </button>
                {coverage(selected) !== 'none' && (
                  <button onClick={() => open('schedule', selected)}>
                    {selected.productionWorkflow?.includeInSchedule
                      ? 'View on schedule'
                      : 'Review in builder'}{' '}
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </PlaceholderContext.Provider>
  )
}
