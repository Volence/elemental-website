'use client'

import React, { useState, useEffect, useRef } from 'react'
import { ProductionWeekFilter, useProductionWeek } from './ProductionWeekFilter'
import { slotSignups } from '@/utilities/productionSignups'
import { DialogA11y } from '@/admin-kit'
import { createPortal } from 'react-dom'
import { useAuth } from '@payloadcms/ui'
import { toast } from '@payloadcms/ui'
import { AlertTriangle, Calendar, CheckCircle, Clapperboard, Clock, Eye, Globe, Lightbulb, Lock, Mic, Target, X } from 'lucide-react'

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
  team: any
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
  const caster = volunteers.casters.find(c => getUserId(c.user) === id)
  return {
    observer: volunteers.observers.some(p => getUserId(p) === id),
    producer: volunteers.producers.some(p => getUserId(p) === id),
    caster: !!caster,
    casterStyle: caster?.style || undefined,
  }
}

// ─── Signup Modal Component ───

function SignupModal({ matchGroup, currentUserId, onClose, onSignup }: {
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
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  if (!matchGroup || !mounted) return null

  const handleSubmit = async () => {
    if (!roles.observer && !roles.producer && !roles.caster) {
      toast.error('Please select at least one role')
      return
    }
    if (submittingRef.current) return
    setSaveError('')
    submittingRef.current = true
    setSubmitting(true)
    try {
      await onSignup(matchGroup, roles)
      toast.success('Availability saved for ' + matchGroup.formattedDate)
      onClose()
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save availability. Please try again.')
    }
    finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return createPortal(
    <div className="signup-modal-overlay" onClick={onClose} role="presentation">
      <DialogA11y onClose={onClose} />
      <div className="signup-modal" role="dialog" aria-modal="true" aria-labelledby="signup-title" onClick={e => e.stopPropagation()}>
        <div className="signup-modal__header">
          <h3 id="signup-title">{editing ? 'Update availability' : 'Sign Up for Time Slot'}</h3>
          <button className="signup-modal__close" onClick={onClose} aria-label="Close modal"><X size={16} /></button>
        </div>
        <div className="signup-modal__body">
          <div className="signup-modal__match-info">
            <h4><Calendar size={14} /> {matchGroup.formattedDate}</h4>
            <p className="signup-modal__match-count">
              {matchGroup.matches.length} match{matchGroup.matches.length > 1 ? 'es' : ''} at this time
            </p>
            <div className="signup-modal__match-list">
              {matchGroup.matches.map(match => (
                <div key={match.id} className="signup-modal__match-item">• {match.title}</div>
              ))}
            </div>
            <p className="signup-modal__note">
              <Lightbulb size={14} /> Availability covers every match in this slot. A production lead confirms assignments.
              {editing && ' Uncheck a role to remove it. To withdraw completely, remove your last role under Pending Signups.'}
            </p>
          </div>
          <div className="signup-modal__roles">
            <label className="signup-checkbox">
              <input type="checkbox" disabled={submitting} checked={roles.observer} onChange={e => setRoles({ ...roles, observer: e.target.checked })} />
              <span><Eye size={14} /> I can observe</span>
            </label>
            <label className="signup-checkbox">
              <input type="checkbox" disabled={submitting} checked={roles.producer} onChange={e => setRoles({ ...roles, producer: e.target.checked })} />
              <span><Clapperboard size={14} /> I can produce</span>
            </label>
            <label className="signup-checkbox">
              <input type="checkbox" disabled={submitting} checked={roles.caster} onChange={e => setRoles({ ...roles, caster: e.target.checked })} />
              <span><Mic size={14} /> I can cast</span>
            </label>
            {roles.caster && (
              <div className="signup-caster-style">
                <label htmlFor="signup-caster-style">Casting style</label>
                <select id="signup-caster-style" disabled={submitting} value={roles.casterStyle || ''} onChange={e => setRoles({ ...roles, casterStyle: e.target.value || undefined })}>
                  <option value="">Not specified</option>
                  <option value="play-by-play">Play-by-Play</option>
                  <option value="color">Color</option>
                  <option value="both">Both</option>
                </select>
              </div>
            )}
          </div>
        </div>
        {saveError && <p className="signup-modal__error" role="alert">{saveError}</p>}
        <div className="signup-modal__footer">
          <button className="signup-modal__cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button className="signup-modal__submit" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Saving…' : editing ? 'Save changes' : 'Sign Up'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ─── Main StaffSignupsView ───

export function StaffSignupsView() {
  const { user } = useAuth()
  const [matches, setMatches] = useState<Match[]>([])
  const [loadError, setLoadError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedMatchGroup, setSelectedMatchGroup] = useState<MatchGroup | null>(null)
  const { week, setWeek, weeks, visible } = useProductionWeek(matches)

  useEffect(() => { fetchMatches() }, [])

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
      body: JSON.stringify({ matchIds: group.matches.map(m => m.id), slotTime: group.dateTime, roles, replaceRoles: true }),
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
    await fetchMatches()
  }

  const handleRemoveSignup = async (group: MatchGroup, role: 'observer' | 'producer' | 'caster') => {
    try {
      const response = await fetch('/api/production/staff-signup', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchIds: group.matches.map(m => m.id), slotTime: group.dateTime, role }),
      })
      if (!response.ok) throw new Error((await response.json()).error || 'Failed to remove signup')
      toast.success('Signup removed')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Failed to remove signup') }
    finally { await fetchMatches() }
  }

  // ─── Grouping & filtering logic ───

  const currentUserId = user?.id ? (typeof user.id === 'number' ? user.id : parseInt(user.id as string, 10)) : null

  const isUserSignedUp = (match: Match, userId: number | null): boolean => {
    if (!userId) return false
    const pw = match.productionWorkflow
    if (!pw) return false
    return !!(
      pw.observerSignups?.some(u => getUserId(u) === userId) ||
      pw.producerSignups?.some(u => getUserId(u) === userId) ||
      pw.casterSignups?.some(c => getUserId(c.user) === userId)
    )
  }

  const holdsRole = (list: (User | number)[] | null | undefined, userId: number | null): boolean =>
    !!userId && (list ?? []).some(u => getUserId(u) === userId)

  const isUserAssigned = (match: Match, userId: number | null): boolean => {
    if (!userId) return false
    const pw = match.productionWorkflow
    if (!pw) return false
    return !!(
      holdsRole(pw.assignedObservers, userId) ||
      holdsRole(pw.assignedProducers, userId) ||
      holdsRole(pw.assignedDirectors, userId) ||
      pw.assignedCasters?.some(c => getUserId(c.user) === userId)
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
    const caster = pw.assignedCasters?.find(c => getUserId(c.user) === userId)
    if (caster) roles.push(caster.style ? `Caster (${caster.style})` : 'Caster')
    return roles
  }

  // Group matches by time
  const groupMatchesByTime = (matchList: Match[]): MatchGroup[] => {
    const grouped = new Map<string, Match[]>()
    matchList.forEach(match => {
      const dt = new Date(match.date).toISOString()
      if (!grouped.has(dt)) grouped.set(dt, [])
      grouped.get(dt)!.push(match)
    })
    return Array.from(grouped.entries())
      .map(([dateTime, matches]) => ({
        dateTime,
        matches,
        formattedDate: new Date(dateTime).toLocaleDateString('en-US', {
          weekday: 'short', month: 'short', day: 'numeric',
          hour: 'numeric', minute: '2-digit',
        }),
      }))
      .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime())
  }

  const matchGroups = groupMatchesByTime(visible)

  // My signups and assignments
  const myAssignments = visible.filter(m => isUserAssigned(m, currentUserId))
  const assignedTimeSlots = new Set(myAssignments.map(m => new Date(m.date).toISOString()))
  const pendingGroups = matchGroups.filter(group => !assignedTimeSlots.has(group.dateTime) &&
    group.matches.some(m => isUserSignedUp(m, currentUserId)))

  if (loading) {
    return <div className="production-dashboard__loading">Loading matches...</div>
  }

  if (loadError) {
    return <div role="alert">Could not load time slots. <button onClick={fetchMatches}>Try again</button></div>
  }

  return (
    <div className="staff-signups-v2">
      {/* Header */}
      <div className="staff-signups-v2__header">
        <h2>Staff Signups</h2>
        <p>Sign up once per time. A lead picks the match and role.</p>
        <div className="staff-signups-v2__tz">
          <Globe size={12} /> Times shown in {Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')}
        </div>
      </div>

      <ProductionWeekFilter week={week} setWeek={setWeek} weeks={weeks} />

      {/* ── My Assignments (compact pills) ── */}
      {myAssignments.length > 0 && (
        <div className="staff-signups-v2__section">
          <h3 className="staff-signups-v2__section-title staff-signups-v2__section-title--confirmed">
            <CheckCircle size={14} /> My Assignments ({myAssignments.length})
          </h3>
          <div className="staff-signups-v2__assignments">
            {myAssignments.map(match => {
              const scheduled = match.productionWorkflow?.includeInSchedule === true
              const assignedRoles = getMyAssignedRoles(match, currentUserId)
              return (
                <div key={match.id} className="staff-signups-v2__assignment-row">
                  <span className="staff-signups-v2__assignment-date">
                    {new Date(match.date).toLocaleDateString('en-US', {
                      weekday: 'short', month: 'short', day: 'numeric',
                      hour: 'numeric', minute: '2-digit',
                    })}
                  </span>
                  <span className="staff-signups-v2__assignment-title">{match.title}</span>
                  {!scheduled && <span className="staff-signups-v2__awaiting">Awaiting schedule</span>}
                  <div className="staff-signups-v2__assignment-roles">
                    {assignedRoles.map((role, idx) => (
                      <span key={idx} className={`staff-signups-v2__role-pill staff-signups-v2__role-pill--${scheduled ? 'confirmed' : 'pending'}`}>
                        <Lock size={10} /> {role}
                      </span>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <p className="staff-signups-v2__tz">Need a change? Contact your production lead to release an assigned slot.</p>
        </div>
      )}

      {/* ── My Pending Signups (compact pills with remove) ── */}
      {pendingGroups.length > 0 && (
        <div className="staff-signups-v2__section">
          <h3 className="staff-signups-v2__section-title staff-signups-v2__section-title--pending">
            <Clock size={14} /> Pending Signups ({pendingGroups.length})
          </h3>
          <div className="staff-signups-v2__pending">
            {pendingGroups.map(group => {
              const roles = myRoles(group, currentUserId)
              const labels = {
                observer: 'Observer', producer: 'Producer',
                caster: roles.casterStyle ? `Caster (${roles.casterStyle})` : 'Caster',
              }
              return (
                <div key={group.dateTime} className="staff-signups-v2__pending-row">
                  <span className="staff-signups-v2__pending-date">{group.formattedDate}</span>
                  <span className="staff-signups-v2__pending-matches">
                    {group.matches.length === 1 ? group.matches[0].title : `${group.matches.length} matches`}
                  </span>
                  <div className="staff-signups-v2__pending-roles">
                    {(['observer', 'producer', 'caster'] as const).map(key => roles[key] && (
                      <span key={key} className={`staff-signups-v2__role-pill staff-signups-v2__role-pill--pending staff-signups-v2__role-pill--${key}`}>
                        {labels[key]}
                        <button
                          className="staff-signups-v2__role-remove"
                          onClick={() => handleRemoveSignup(group, key)}
                          aria-label={`Remove ${labels[key]} signup for ${group.formattedDate}`}
                          title="Remove signup"
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Available Time Slots (compact table) ── */}
      <div className="staff-signups-v2__section">
        <h3 className="staff-signups-v2__section-title">
          Available Time Slots ({matchGroups.length})
        </h3>
        {matchGroups.length === 0 ? (
          <div className="staff-signups-v2__empty">No upcoming time slots available for signup.</div>
        ) : (
          <div className="collection-list-tab__table-wrap">
            <table className="collection-list-tab__table">
              <thead>
                <tr>
                  <th>Date & Time</th>
                  <th>Matches</th>
                  <th style={{ textAlign: 'center' }}><Eye size={12} /> Obs</th>
                  <th style={{ textAlign: 'center' }}><Clapperboard size={12} /> Prod</th>
                  <th style={{ textAlign: 'center' }}><Mic size={12} /> Cast</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {matchGroups.map(group => {
                  const volunteers = slotSignups<User | number>(group.matches)
                  const counts = { observers: volunteers.observers.length, producers: volunteers.producers.length, casters: volunteers.casters.length }
                  const userSignedUp = group.matches.some(m => isUserSignedUp(m, currentUserId))
                  const userAssigned = assignedTimeSlots.has(group.dateTime)
                  const scheduled = group.matches.some(m => m.productionWorkflow?.includeInSchedule && isUserAssigned(m, currentUserId))
                  const hasReschedule = group.matches.some(m => m.productionWorkflow?.dateChanged)
                  const totalSignups = counts.observers + counts.producers + counts.casters

                  return (
                    <tr key={group.dateTime} className={`collection-list-tab__row ${hasReschedule ? 'collection-list-tab__row--warning' : ''}`}>
                      <td className="staff-signups-v2__td-date">
                        {group.formattedDate}
                        {hasReschedule && (
                          <span className="staff-signups-v2__reschedule-icon" title="Rescheduled - signups were reset">
                            <AlertTriangle size={12} />
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="staff-signups-v2__match-tags">
                          {group.matches.map(m => (
                            <span key={m.id} className="staff-signups-v2__match-tag">
                              {m.title}
                              {m.isTournamentSlot && <Target size={10} className="staff-signups-v2__slot-icon" />}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td data-label="Obs" className="staff-signups-v2__td-count">
                        <span className={counts.observers > 0 ? 'staff-signups-v2__count--has' : 'staff-signups-v2__count--none'}>
                          {counts.observers}
                        </span>
                      </td>
                      <td data-label="Prod" className="staff-signups-v2__td-count">
                        <span className={counts.producers > 0 ? 'staff-signups-v2__count--has' : 'staff-signups-v2__count--none'}>
                          {counts.producers}
                        </span>
                      </td>
                      <td data-label="Cast" className="staff-signups-v2__td-count">
                        <span className={counts.casters > 0 ? 'staff-signups-v2__count--has' : 'staff-signups-v2__count--none'}>
                          {counts.casters}
                        </span>
                      </td>
                      <td>
                        {userAssigned ? (
                          <span className="collection-list-tab__badge collection-list-tab__badge--complete">{scheduled ? 'Assigned' : 'Awaiting schedule'}</span>
                        ) : userSignedUp ? (
                          <span className="collection-list-tab__badge collection-list-tab__badge--scheduled">Signed Up</span>
                        ) : totalSignups === 0 ? (
                          <span className="collection-list-tab__badge collection-list-tab__badge--cancelled">Needs Staff</span>
                        ) : (
                          <span className="collection-list-tab__badge">Open</span>
                        )}
                      </td>
                      <td>
                        {!userAssigned && <button
                          className={`staff-signups-v2__action-btn ${userSignedUp ? 'staff-signups-v2__action-btn--active' : ''}`}
                          onClick={() => setSelectedMatchGroup(group)}
                        >
                          {userSignedUp ? 'Edit roles' : 'Sign Up'}
                        </button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
