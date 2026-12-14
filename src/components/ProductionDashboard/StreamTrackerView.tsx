'use client'

import React, { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { ErrorState, LoadingState } from '@/admin-kit'
import { daysSince, rotationStatus, type Rotation } from '@/utilities/broadcastRotation'
import { useProductionNavigation } from './Workspace'
import { useRotation } from './useRotation'

const shortDate = (date: string) =>
  new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'America/New_York',
  })

export function RotationLabel({
  team,
  now,
  showName = false,
}: {
  team: Rotation
  now: Date
  showName?: boolean
}) {
  const status = rotationStatus(team, now)
  return (
    <span className="pw-history">
      {showName && <b>{team.name}</b>}
      <span className={`pw-age is-${status}`}>{status}</span>
      {team.lastAired ? (
        <span title={new Date(team.lastAired).toLocaleString()}>
          {shortDate(team.lastAired)} · {daysSince(team.lastAired, now)}d
        </span>
      ) : (
        team.lastScheduled && (
          <span title="Previously selected, airtime unconfirmed">
            Plan · {shortDate(team.lastScheduled)}
          </span>
        )
      )}
    </span>
  )
}

export function StreamTrackerView() {
  const { data, error, retry } = useRotation()
  const [filter, setFilter] = useState('All teams')
  const [region, setRegion] = useState('')
  const { open } = useProductionNavigation()
  if (error) return <ErrorState message="Could not load broadcast history." onRetry={retry} />
  if (!data) return <LoadingState rows={4} label="Loading team rotation" />
  const { teams, now } = data
  const visible = teams.filter(
    (t) =>
      (!region || t.region === region) &&
      (filter === 'All teams' ||
        (filter === 'Planned' ? t.planned.length > 0 : rotationStatus(t, now) === filter)),
  )
  return (
    <section className="pw">
      <div className="pw-head">
        <h2>Stream tracker</h2>
        <button className="pw-primary" onClick={() => open('schedule')}>
          Schedule Builder <ArrowRight size={15} />
        </button>
      </div>
      <p className="pw-note">
        Confirm broadcasts in Show day. Earlier selections without confirmation are shown as
        unverified. Dates use Eastern time.
      </p>
      <div className="pw-tools">
        <select
          aria-label="Filter region"
          value={region}
          onChange={(e) => setRegion(e.target.value)}
        >
          <option value="">All regions</option>
          {[...new Set(teams.map((t) => t.region))].filter(Boolean).map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select
          aria-label="Filter rotation"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {['All teams', 'Due', 'Never', 'Aging', 'Recent', 'Unverified', 'Planned'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span>{visible.length} teams</span>
      </div>
      <div className="pw-panel">
        <div className="pw-track pw-cols">
          <span>Team</span>
          <span>Last aired</span>
          <span>Confirmed</span>
          <span>Next booking</span>
        </div>
        {visible.map((t) => (
          <div key={t.id} className="pw-track">
            <span>
              <b>{t.name}</b> · {t.region}
            </span>
            <RotationLabel team={t} now={now} />
            <small>{t.total} aired</small>
            {t.planned.length ? (
              <button className="pw-link" onClick={() => open('schedule', t.planned[0])}>
                Planned {shortDate(t.planned[0].date)} <ArrowRight size={14} />
              </button>
            ) : (
              <small>No upcoming booking</small>
            )}
          </div>
        ))}
        {!visible.length && <p className="pw-empty">No teams match these filters.</p>}
      </div>
    </section>
  )
}
