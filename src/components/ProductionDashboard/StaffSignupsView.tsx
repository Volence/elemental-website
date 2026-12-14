'use client'

import React, { useState, useEffect, useRef } from 'react'
import { ProductionWeekFilter, useProductionWeek } from './ProductionWeekFilter'
import { slotSignups } from '@/utilities/productionSignups'
import { AdminModal } from '@/admin-kit'
import { localSlot, useProductionNavigation } from './Workspace'
import { useAccess } from '@/access/useAccess'
import { toast, useAuth } from '@payloadcms/ui'
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle,
  ChevronDown,
  Clapperboard,
  Clock,
  Eye,
  Globe,
  Mic,
  Swords,
  Target,
  X,
} from 'lucide-react'

interface User {
  id: number
  name?: string
  email?: string
}

interface CasterSignup {
  user: User | number
  style?: string
}

interface Match {
  id: number
  title: string
  date: string
  opponent: string
  region?: string
  faceitLobby?: string
  isTournamentSlot?: boolean
  productionWorkflow?: {
    observerSignups?: (User | number)[]
    producerSignups?: (User | number)[]
    casterSignups?: CasterSignup[]
    assignedObservers?: (User | number)[]
    assignedProducers?: (User | number)[]
    assignedDirectors?: (User | number)[]
    assignedCasters?: CasterSignup[]
    includeInSchedule?: boolean
    dateChanged?: boolean
    previousDate?: string
  }
}

interface SignupRoles {
  observer: boolean
  producer: boolean
  caster: boolean
  casterStyle?: string
}

interface MatchGroup {
  dateTime: string
  matches: Match[]
  formattedDate: string
}

// ─── Utility functions ───

const getUserId = (user: User | number | null | undefined): number | null => {
  if (!user) return null
  if (typeof user === 'number') return user
  return user.id
}

function myRoles(group: MatchGroup, id: number | null) {
  const volunteers = slotSignups<User | number>(group.matches)
  const caster = volunteers.casters.find((c) => getUserId(c.user) === id)
  return {
    observer: volunteers.observers.some((p) => getUserId(p) === id),
    producer: volunteers.producers.some((p) => getUserId(p) === id),
    caster: !!caster,
    casterStyle: caster?.style || undefined,
  }
}

// ─── Signup Modal Component ───

const signupRoles = [
  { key: 'observer', label: 'Observer', Icon: Eye },
  { key: 'producer', label: 'Producer', Icon: Clapperboard },
  { key: 'caster', label: 'Caster', Icon: Mic },
] as const

function SignupModal({
  matchGroup,
  currentUserId,
  onClose,
  onSignup,
}: {
  matchGroup: MatchGroup
  currentUserId: number | null
  onClose: () => void
  onSignup: (group: MatchGroup, roles: SignupRoles) => Promise<void>
}) {
  const [roles, setRoles] = useState<SignupRoles>(() => myRoles(matchGroup, currentUserId))
  const existing = myRoles(matchGroup, currentUserId)
  const editing = existing.observer || existing.producer || existing.caster
  const [submitting, setSubmitting] = useState(false)
  const [saveError, setSaveError] = useState('')
  // Guards the submit synchronously; the `submitting` state only disables the button after a render.
  const submittingRef = useRef(false)
  const [showMatches, setShowMatches] = useState(false)
  const hasRole = signupRoles.some(({ key }) => roles[key])
  const { matches } = matchGroup

  const handleSubmit = async () => {
    if (!hasRole || submittingRef.current) return
    setSaveError('')
    submittingRef.current = true
    setSubmitting(true)
    try {
      await onSignup(matchGroup, roles)
      toast.success('Availability saved for ' + matchGroup.formattedDate)
      onClose()
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Could not save availability. Please try again.',
      )
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <AdminModal
      open
      className="pw-signup"
      onClose={() => {
        if (!submittingRef.current) onClose()
      }}
      icon={<Calendar size={21} aria-hidden />}
      title={
        <>
          <span>{editing ? 'Edit availability' : 'Staff signup'}</span>
          <time dateTime={matchGroup.dateTime}>{localSlot(matchGroup.dateTime)}</time>
        </>
      }
      footer={
        <>
          {saveError && <p role="alert">{saveError}</p>}
          <button className="kit-btn" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button className="pw-save" onClick={handleSubmit} disabled={submitting || !hasRole}>
            {submitting ? 'Saving…' : editing ? 'Save changes' : 'Sign Up'}
          </button>
        </>
      }
    >
      <fieldset>
        <legend>Which roles can you cover?</legend>
        <div className="pw-signup__roles">
          {signupRoles.map(({ key, label, Icon }) => (
            <label className="pw-signup__role" key={key}>
              <Icon size={22} aria-hidden />
              <input
                type="checkbox"
                disabled={submitting}
                checked={roles[key]}
                onChange={(e) => setRoles({ ...roles, [key]: e.target.checked })}
              />
              <span aria-hidden>
                <Check size={14} strokeWidth={3} />
              </span>
              {label}
            </label>
          ))}
        </div>
        {roles.caster && (
          <div className="pw-signup__style">
            <label htmlFor="signup-caster-style">Casting style</label>
            <select
              disabled={submitting}
              id="signup-caster-style"
              value={roles.casterStyle || ''}
              onChange={(e) => setRoles({ ...roles, casterStyle: e.target.value || undefined })}
            >
              <option value="">Not specified</option>
              <option value="play-by-play">Play-by-play</option>
              <option value="color">Color</option>
              <option value="both">Both</option>
            </select>
          </div>
        )}
      </fieldset>
      <p className="pw-signup__hint">
        {editing && !hasRole
          ? 'Keep at least one role here. To withdraw, remove your roles from the time slot list.'
          : 'Pick any roles for this slot. A lead confirms your match and role.'}
      </p>
      <div className="pw-signup__matches">
        {matches.length === 1 ? (
          <div>
            <Swords size={17} aria-hidden /> {matches[0].title}
          </div>
        ) : (
          <>
            <button
              type="button"
              aria-expanded={showMatches}
              aria-controls="signup-matches"
              onClick={() => setShowMatches(!showMatches)}
            >
              <Swords size={17} aria-hidden />
              {matches.length} matches in this slot
              <ChevronDown size={16} aria-hidden />
            </button>
            <ul id="signup-matches" hidden={!showMatches}>
              {matches.map((match) => (
                <li key={match.id}>{match.title}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </AdminModal>
  )
}

// ─── Main StaffSignupsView ───

export function StaffSignupsView() {
  const { user } = useAuth()
  const { open, matchId } = useProductionNavigation()
  const { access } = useAccess()
  function viewShift(match: Match) {
    open(
      access?.departments.production === 'lead' && !match.productionWorkflow?.includeInSchedule
        ? 'assignment'
        : 'show',
      match,
    )
  }
  const [filter, setFilter] = useState('All slots')
  const [matches, setMatches] = useState<Match[]>([])
  const [loadError, setLoadError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedMatchGroup, setSelectedMatchGroup] = useState<MatchGroup | null>(null)
  const { week, setWeek, weeks, visible } = useProductionWeek(matches)

  useEffect(() => {
    fetchMatches()
  }, [])

  const fetchMatches = async () => {
    try {
      setLoading(true)
      setLoadError(false)
      const response = await fetch('/api/production/matches-with-signups')
      if (!response.ok) throw new Error('Could not load time slots')
      const data = await response.json()
      setMatches(data.docs || [])
    } catch (error) {
      setLoadError(true)
      console.error('Error fetching matches:', error)
    } finally {
      setLoading(false)
    }
  }

  // One request per time slot: the server writes the slot's matches one at a time. Firing a
  // request per match at once raced other signups for the same slot and scattered them.
  const handleSignup = async (group: MatchGroup, roles: SignupRoles) => {
    const response = await fetch('/api/production/staff-signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        matchIds: group.matches.map((m) => m.id),
        slotTime: group.dateTime,
        roles,
        replaceRoles: true,
      }),
    }).catch(() => null)
    if (!response?.ok) {
      const body = await response?.json().catch(() => null)
      if (response?.status === 409) {
        setSelectedMatchGroup(null)
        toast.error(body?.error || 'This time slot changed. Review the updated matches.')
        await fetchMatches()
      }
      // Refreshing unmounts the form. Keep the draft on a temporary failure.
      throw new Error(body?.error || 'Could not save availability. Please try again.')
    }
    if (filter === 'Open') setFilter('My week')
    await fetchMatches()
  }

  const handleRemoveSignup = async (
    group: MatchGroup,
    role: 'observer' | 'producer' | 'caster',
  ) => {
    try {
      const response = await fetch('/api/production/staff-signup', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          matchIds: group.matches.map((m) => m.id),
          slotTime: group.dateTime,
          role,
        }),
      })
      if (!response.ok) throw new Error((await response.json()).error || 'Failed to remove signup')
      toast.success('Signup removed')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to remove signup')
    } finally {
      await fetchMatches()
    }
  }

  // ─── Grouping & filtering logic ───

  const currentUserId = user?.id
    ? typeof user.id === 'number'
      ? user.id
      : parseInt(user.id as string, 10)
    : null

  const isUserSignedUp = (match: Match, userId: number | null): boolean => {
    if (!userId) return false
    const pw = match.productionWorkflow
    if (!pw) return false
    return !!(
      pw.observerSignups?.some((u) => getUserId(u) === userId) ||
      pw.producerSignups?.some((u) => getUserId(u) === userId) ||
      pw.casterSignups?.some((c) => getUserId(c.user) === userId)
    )
  }

  const holdsRole = (list: (User | number)[] | null | undefined, userId: number | null): boolean =>
    !!userId && (list ?? []).some((u) => getUserId(u) === userId)

  const isUserAssigned = (match: Match, userId: number | null): boolean => {
    if (!userId) return false
    const pw = match.productionWorkflow
    if (!pw) return false
    return !!(
      holdsRole(pw.assignedObservers, userId) ||
      holdsRole(pw.assignedProducers, userId) ||
      holdsRole(pw.assignedDirectors, userId) ||
      pw.assignedCasters?.some((c) => getUserId(c.user) === userId)
    )
  }

  const getMyAssignedRoles = (match: Match, userId: number | null): string[] => {
    if (!userId) return []
    const pw = match.productionWorkflow
    if (!pw) return []
    const roles: string[] = []
    if (holdsRole(pw.assignedObservers, userId)) roles.push('Observer')
    if (holdsRole(pw.assignedProducers, userId)) roles.push('Producer')
    if (holdsRole(pw.assignedDirectors, userId)) roles.push('Director')
    const caster = pw.assignedCasters?.find((c) => getUserId(c.user) === userId)
    if (caster) roles.push(caster.style ? `Caster (${caster.style})` : 'Caster')
    return roles
  }

  // Group matches by time
  const groupMatchesByTime = (matchList: Match[]): MatchGroup[] => {
    const grouped = new Map<string, Match[]>()
    matchList.forEach((match) => {
      const dt = new Date(match.date).toISOString()
      if (!grouped.has(dt)) grouped.set(dt, [])
      grouped.get(dt)!.push(match)
    })
    return Array.from(grouped.entries())
      .map(([dateTime, matches]) => ({
        dateTime,
        matches,
        formattedDate: new Date(dateTime).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
      }))
      .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime())
  }

  const matchGroups = groupMatchesByTime(visible)

  // My signups and assignments
  const myAssignments = visible.filter((m) => isUserAssigned(m, currentUserId))
  const assignedTimeSlots = new Set(myAssignments.map((m) => new Date(m.date).toISOString()))
  const pendingGroups = matchGroups.filter(
    (group) =>
      !assignedTimeSlots.has(group.dateTime) &&
      group.matches.some((m) => isUserSignedUp(m, currentUserId)),
  )

  const upcoming =
    myAssignments.find(
      (m) => Date.parse(m.date) >= Date.now() && m.productionWorkflow?.includeInSchedule,
    ) ??
    myAssignments.find((m) => Date.parse(m.date) >= Date.now()) ??
    myAssignments[0]
  const shown = matchGroups.filter((g) => {
    const mine =
      assignedTimeSlots.has(g.dateTime) || g.matches.some((m) => isUserSignedUp(m, currentUserId))
    return filter === 'All slots' || (filter === 'My week' ? mine : !mine)
  })
  if (loading) {
    return <div className="production-dashboard__loading">Loading matches...</div>
  }

  if (loadError) {
    return (
      <div role="alert">
        Could not load time slots. <button onClick={fetchMatches}>Try again</button>
      </div>
    )
  }

  return (
    <div className="staff-signups-v2 pw">
      <div className="pw-head">
        <h2>Staff Signups</h2>
        <ProductionWeekFilter week={week} setWeek={setWeek} weeks={weeks} />
      </div>
      <div className="pw-tiles">
        <div className="pw-panel">
          <strong className="pw-green">
            <CheckCircle size={15} /> Assigned · {myAssignments.length}
          </strong>
          <b>{upcoming?.title || 'No assignments yet'}</b>
          {upcoming && (
            <>
              <small>
                {localSlot(upcoming.date)} ·{' '}
                {getMyAssignedRoles(upcoming, currentUserId).join(', ')}
              </small>
              <button className="pw-link" onClick={() => viewShift(upcoming)}>
                View shift →
              </button>
            </>
          )}
        </div>
        <div className="pw-panel">
          <strong className="pw-amber">
            <Clock size={15} /> Pending · {pendingGroups.length}
          </strong>
          <b>{pendingGroups[0]?.formattedDate || 'No pending signups'}</b>
          <button className="pw-link" onClick={() => setFilter('My week')}>
            Review my week →
          </button>
        </div>
        <div className="pw-panel">
          <strong>Availability</strong>
          <b>One signup per time slot</b>
          <small>Choose any roles you can cover. A lead confirms the match and role.</small>
          <button className="pw-link" onClick={() => setFilter('Open')}>
            Find open slots →
          </button>
        </div>
      </div>
      <div className="pw-tools">
        <div className="pw-seg">
          {['All slots', 'My week', 'Open'].map((t) => (
            <button key={t} aria-pressed={filter === t} onClick={() => setFilter(t)}>
              {t}
            </button>
          ))}
        </div>
        <small>
          <Globe size={13} /> Times in{' '}
          {Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')}
        </small>
      </div>

      <div className="pw-panel">
        <div className="pw-cap">
          <h3>Time slots ({shown.length})</h3>
          <small>One signup covers the whole slot.</small>
        </div>
        {!shown.length && <p className="pw-empty">No slots in this view.</p>}
        <table className="pw-slots">
          <thead>
            <tr>
              <th>Local time</th>
              <th>Matchups</th>
              <th>Volunteers</th>
              <th>Your status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((group) => {
              const volunteers = slotSignups<User | number>(group.matches)
              const assigned = group.matches.filter((m) => isUserAssigned(m, currentUserId))
              const signed = group.matches.some((m) => isUserSignedUp(m, currentUserId))
              const roles = myRoles(group, currentUserId)
              const labels = {
                observer: 'Observer',
                producer: 'Producer',
                caster: roles.casterStyle ? 'Caster (' + roles.casterStyle + ')' : 'Caster',
              }
              return (
                <tr
                  key={group.dateTime}
                  className={group.matches.some((m) => m.id === matchId) ? 'is-focused' : ''}
                >
                  <td>
                    <b>{group.formattedDate}</b>
                    {group.matches.some((m) => m.productionWorkflow?.dateChanged) && (
                      <small className="pw-amber">
                        <AlertTriangle size={14} /> Rescheduled
                      </small>
                    )}
                  </td>
                  <td>
                    {group.matches.map((m) => {
                      const mine = assigned.includes(m)
                      return (
                        <div key={m.id} className={mine ? 'staff-signups-v2__assignment-row' : ''}>
                          <span>
                            {m.title}
                            {m.isTournamentSlot && <Target size={13} />}
                          </span>
                          {mine && (
                            <small className="pw-green">
                              {getMyAssignedRoles(m, currentUserId).join(' · ')}
                            </small>
                          )}
                        </div>
                      )
                    })}
                  </td>
                  <td>
                    <div className="pw-actions">
                      <span title="Observers">
                        <Eye size={14} /> {volunteers.observers.length}
                      </span>
                      <span title="Producers">
                        <Clapperboard size={14} /> {volunteers.producers.length}
                      </span>
                      <span title="Casters">
                        <Mic size={14} /> {volunteers.casters.length}
                      </span>
                    </div>
                  </td>
                  <td>
                    {assigned.length > 0 ? (
                      <span className="pw-green">
                        {assigned.some((m) => m.productionWorkflow?.includeInSchedule)
                          ? 'Assigned'
                          : 'Awaiting schedule'}
                      </span>
                    ) : signed ? (
                      <>
                        <span className="pw-amber">Signed Up</span>
                        {(['observer', 'producer', 'caster'] as const).map(
                          (key) =>
                            roles[key] && (
                              <button
                                key={key}
                                className="pw-role"
                                onClick={() => handleRemoveSignup(group, key)}
                                aria-label={`Remove ${labels[key]} signup for ${group.formattedDate}`}
                              >
                                {labels[key]} <X size={12} />
                              </button>
                            ),
                        )}
                      </>
                    ) : (
                      'Open'
                    )}
                  </td>
                  <td>
                    {assigned.length ? (
                      assigned.map((m) => (
                        <button key={m.id} className="pw-slot-action" onClick={() => viewShift(m)}>
                          {assigned.length === 1 ? 'View shift' : m.title} →
                        </button>
                      ))
                    ) : (
                      <button
                        className="pw-slot-action"
                        onClick={() => setSelectedMatchGroup(group)}
                      >
                        {signed ? 'Edit roles' : '+ Sign Up'}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {myAssignments.length > 0 && (
        <small>Contact your production lead to release a confirmed shift.</small>
      )}

      {/* Signup Modal */}
      {selectedMatchGroup && (
        <SignupModal
          matchGroup={selectedMatchGroup}
          currentUserId={currentUserId}
          onClose={() => setSelectedMatchGroup(null)}
          onSignup={handleSignup}
        />
      )}
    </div>
  )
}
