'use client'

import React, { useEffect, useState } from 'react'
import { CheckCircle, Copy, RefreshCw } from 'lucide-react'
import { toast } from '@payloadcms/ui'
import { useUrlParamState, ErrorState, LoadingState } from '@/admin-kit'
import type { Match } from '@/payload-types'
import { mondayKey, scheduleDayStart } from '@/utilities/productionSchedulePost'
import { Coverage, lobbyUrl, localSlot, MatchName, useProductionNavigation } from './Workspace'
import { ProductionWeekFilter } from './ProductionWeekFilter'

export function ShowDay({ lead }: { lead: boolean }) {
  const [selection, setWeek] = useUrlParamState('week', '')
  const week = selection || mondayKey(new Date())
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const [rows, setRows] = useState<Match[]>()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const { matchId, select, open } = useProductionNavigation()
  const start = Date.parse(week + 'T12:00:00Z')
  const weeks = Number.isFinite(start)
    ? [
        ...new Set([
          mondayKey(new Date()),
          ...[-7, 0, 7].map((n) => new Date(start + n * 86400000).toISOString().slice(0, 10)),
        ]),
      ].sort()
    : []
  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    setRows(undefined)
    fetch('/api/production/show-day?week=' + encodeURIComponent(week), {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (r) => {
        if (!r.ok) throw new Error()
        const data = await r.json()
        if (!controller.signal.aborted) setRows(data.shifts)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [week, refresh])
  const m =
    rows?.find((r) => r.id === matchId) ??
    rows?.find((r) => !r.broadcastAiredAt && Date.parse(r.date) >= now - 2 * 3600000) ??
    rows?.[0]
  const pw = m?.productionWorkflow
  const url = lobbyUrl(m?.faceitLobby)
  const reload = () => setRefresh((x) => x + 1)
  async function mark(match: Match) {
    setBusy(true)
    try {
      const res = await fetch('/api/matches/' + match.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ broadcastAiredAt: match.broadcastAiredAt ? null : match.date }),
      })
      if (!res.ok) throw new Error()
      toast.success(match.broadcastAiredAt ? 'Confirmation removed' : 'Broadcast confirmed')
      if (match.id !== matchId) select(String(match.id))
      reload()
    } catch {
      toast.error('Unable to update airtime. Refresh and try again.')
    } finally {
      setBusy(false)
    }
  }
  const crew = [
    ['Observer', pw?.assignedObservers],
    ['Producer', pw?.assignedProducers],
    ['Director', pw?.assignedDirectors],
    ['Caster', pw?.assignedCasters?.map((c) => c.user)],
  ] as const
  return (
    <section className="pw">
      <div className="pw-head">
        <h2>{lead ? 'Show day' : 'My shifts'}</h2>
        <ProductionWeekFilter
          single
          week={week}
          weeks={weeks}
          setWeek={(w) => {
            select('')
            setWeek(w)
          }}
        />
        <button onClick={reload}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>
      {error ? (
        <ErrorState
          message="Could not load broadcasts."
          onRetry={() => {
            if (!weeks.length || mondayKey(new Date(start)) !== week) setWeek('')
            reload()
          }}
        />
      ) : !rows ? (
        <LoadingState label="Loading shifts" rows={3} />
      ) : !m ? (
        <div className="pw-empty">
          No {lead ? 'scheduled broadcasts' : 'assigned shifts'} this week.
        </div>
      ) : (
        <div className="pw-split pw-assign">
          <div className="pw-panel">
            <div className="pw-cap">
              <h3>{lead ? 'Run of show' : 'Your assignments'}</h3>
              <small>
                {rows.length} {rows.length === 1 ? 'match' : 'matches'}
              </small>
            </div>
            <div className="pw-scroll">
              {rows.map((row) => (
                <button
                  key={row.id}
                  className={`pw-option ${row === m ? 'is-picked' : ''}`}
                  aria-pressed={row === m}
                  onClick={() => select(String(row.id))}
                >
                  <span className="pw-grow">
                    <MatchName match={row} />
                    <small>{localSlot(row.date)}</small>
                  </span>
                  {row.broadcastAiredAt && (
                    <span className="pw-green">
                      <CheckCircle size={15} /> Aired
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
          <div className="pw-panel">
            <div className="pw-cap">
              <strong>{localSlot(m.date)}</strong>
              <Coverage status={pw?.coverageStatus} />
            </div>
            <div className="pw-cap">
              <h3>
                <MatchName match={m} />
              </h3>
              <small>
                {m.region} · {m.league}
              </small>
            </div>
            {!pw?.includeInSchedule && <div className="pw-note">Awaiting broadcast selection</div>}
            {crew.map(([role, people]) => {
              const names = (people || []).map((person) =>
                typeof person === 'number' ? 'Staff #' + person : person.name || 'Assigned',
              )
              names.push(
                ...(pw?.placeholderStaff ?? [])
                  .filter((p) => p.role === role.toLowerCase())
                  .map((p) => p.name),
              )
              if (!names.length && role === 'Director') return null
              return (
                <div className="pw-cap" key={role}>
                  <small>{role}</small>
                  <strong>{names.join(', ') || 'Unassigned'}</strong>
                </div>
              )
            })}
            <div className="pw-cap">
              {url ? (
                <a className="pw-link" href={url} target="_blank" rel="noreferrer">
                  Open FACEIT lobby ↗
                </a>
              ) : (
                m.faceitLobby || 'No lobby yet'
              )}
              {m.faceitLobby && (
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(m.faceitLobby!)
                      toast.success('Copied')
                    } catch {
                      toast.error('Could not copy lobby')
                    }
                  }}
                >
                  <Copy size={15} />
                  Copy lobby
                </button>
              )}
            </div>
            {lead && (
              <div className="pw-cap">
                {m.status === 'scheduled' &&
                  !pw?.isArchived &&
                  Date.parse(m.date) >= scheduleDayStart().getTime() && (
                    <button className="pw-link" onClick={() => open('assignment', m)}>
                      Review crew →
                    </button>
                  )}
                {Date.parse(m.date) <= now || m.broadcastAiredAt ? (
                  <button disabled={busy} className="pw-primary" onClick={() => mark(m)}>
                    {m.broadcastAiredAt ? 'Undo aired confirmation' : 'Mark as aired'}
                  </button>
                ) : (
                  <small>Confirm airtime after the match starts.</small>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
