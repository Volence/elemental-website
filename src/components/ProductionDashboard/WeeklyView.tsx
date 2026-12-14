'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { toast } from '@payloadcms/ui'
import {
  ChevronDown,
  Copy,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  ArrowUpRight,
} from 'lucide-react'
import { ErrorState, AdminModal } from '@/admin-kit'
import { fetchAllDocs } from '@/admin-kit/fetchAll'
import type { Match, Team } from '@/payload-types'
import { ProductionWeekFilter, useProductionWeek } from './ProductionWeekFilter'
import { useProductionMatches } from './useProductionMatches'
import {
  Coverage,
  coverageNames,
  groupBySlot,
  lobbyUrl,
  localSlot,
  MatchName,
  useProductionNavigation,
} from './Workspace'
import { matchRegionOptions } from '@/utilities/matchSearch'
import { relId } from '@/utilities/productionCoverage'

const priorities = ['none', 'low', 'medium', 'high', 'urgent']
const regions = matchRegionOptions.map((option) => option.value)
const label = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1)
type Patch = Record<string, unknown>

function MatchEditor({
  match,
  onClose,
  save,
  busy,
}: {
  match: Match
  onClose: () => void
  save: (patch: Patch) => Promise<boolean>
  busy: boolean
}) {
  const [teams, setTeams] = useState<Pick<Team, 'id' | 'name'>[]>([])
  const [failed, setFailed] = useState(false)
  const [types, setTypes] = useState([match.team1Type ?? 'internal', match.team2Type ?? 'external'])
  const [ids, setIds] = useState([
    relId(match.team1Internal ?? match.team),
    relId(match.team2Internal),
  ])
  const [names, setNames] = useState([
    match.team1External ?? '',
    match.team2External ?? match.opponent ?? '',
  ])
  const [lobby, setLobby] = useState(match.faceitLobby ?? '')
  const [changed, setChanged] = useState(false)
  React.useEffect(() => {
    const controller = new AbortController()
    fetchAllDocs<Team>('/api/teams?sort=name&depth=0&select[name]=true', {
      init: { signal: controller.signal },
    })
      .then(setTeams)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [])
  const submit = async () => {
    const data: Patch = {}
    if (lobby.trim() !== (match.faceitLobby ?? '')) data.faceitLobby = lobby.trim()
    if (changed) {
      const labels = types.map((t, i) =>
        t === 'internal' ? teams.find((team) => team.id === ids[i])?.name : names[i].trim(),
      )
      if (!labels[0] || !labels[1]) return toast.error('Choose both teams or enter their names.')
      if (types.every((t) => t === 'internal') && ids[0] === ids[1])
        return toast.error('Choose two different teams.')
      types.forEach((t, i) => {
        data[`team${i + 1}Type`] = t
        data[`team${i + 1}Internal`] = t === 'internal' ? ids[i] : null
        data[`team${i + 1}External`] = t === 'external' ? labels[i] : null
      })
      data.team = types[0] === 'internal' ? ids[0] : null
      data.opponent = labels[1]
      data.title = '' // The match hook formats internal and external team names.
    }
    if (!Object.keys(data).length || (await save(data))) onClose()
  }
  return (
    <AdminModal
      open
      title="Edit matchup"
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={
        <>
          <Link href={`/admin/collections/matches/${match.id}`}>Full match editor</Link>
          <button type="button" className="pw-save" disabled={busy} onClick={submit}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </>
      }
    >
      <div className="pw-editor">
        {failed && <p role="alert">Team list unavailable. Close and reopen to retry.</p>}
        {(!match.matchType || match.matchType === 'team-match' || match.isTournamentSlot) &&
          types.map((type, i) => (
            <fieldset key={i} disabled={busy || failed}>
              <legend>{i ? 'Opponent' : 'Team'}</legend>
              <select
                aria-label={i ? 'Opponent type' : 'Team type'}
                value={type}
                onChange={(e) => {
                  const next = e.target.value === 'internal' ? 'internal' : 'external'
                  setChanged(true)
                  setTypes(types.map((t, j) => (i === j ? next : t)))
                  if (next === 'external' && !names[i])
                    setNames(
                      names.map((n, j) =>
                        i === j ? (teams.find((t) => t.id === ids[i])?.name ?? '') : n,
                      ),
                    )
                }}
              >
                <option value="internal">ELMT</option>
                <option value="external">External</option>
              </select>
              {type === 'internal' ? (
                <select
                  aria-label={i ? 'Opponent' : 'Team'}
                  value={ids[i] ?? ''}
                  onChange={(e) => {
                    setChanged(true)
                    setIds(ids.map((id, j) => (i === j ? Number(e.target.value) : id)))
                  }}
                >
                  <option value="">Choose team</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label={i ? 'Opponent name' : 'Team name'}
                  value={names[i]}
                  onChange={(e) => {
                    setChanged(true)
                    setNames(names.map((n, j) => (i === j ? e.target.value : n)))
                  }}
                />
              )}
            </fieldset>
          ))}
        <label>
          Lobby URL or code
          <input disabled={busy} value={lobby} onChange={(e) => setLobby(e.target.value)} />
        </label>
      </div>
    </AdminModal>
  )
}

export function WeeklyView({ canCreate }: { canCreate: boolean }) {
  const [generating, setGenerating] = useState(false)
  const [region, setRegion] = useState('')
  const [priority, setPriority] = useState('')
  const [search, setSearch] = useState('')
  const [coverage, setCoverage] = useState('')
  const [archived, setArchived] = useState(false)
  const [missing, setMissing] = useState(false)
  const [editing, setEditing] = useState<Match>()
  const [saving, setSaving] = useState<number[]>([])
  const { matches, setMatches, loading, loadError, fetchMatches } = useProductionMatches<Match>({
    archived,
  })
  const { visible, week, weeks, setWeek } = useProductionWeek(matches)
  const { open } = useProductionNavigation()
  const save = async (m: Match, patch: Patch) => {
    setSaving((ids) => [...ids, m.id])
    try {
      const res = await fetch(`/api/matches/${m.id}?depth=2`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) throw new Error()
      const { doc } = await res.json()
      setMatches((prev) => prev.map((row) => (row.id === m.id ? doc : row)))
      toast.success('Match updated')
      return true
    } catch {
      toast.error('Could not save the match. Try again.')
      return false
    } finally {
      setSaving((ids) => ids.filter((id) => id !== m.id))
    }
  }

  const syncTournamentTeams = async () => {
    try {
      setGenerating(true)
      const response = await fetch('/api/production/sync-tournament-teams', {
        method: 'POST',
      })

      if (response.ok) {
        const result = await response.json()
        toast.success(`Synced ${result.syncedCount} team-tournament relationships`)
      } else {
        const error = await response.json()
        toast.error(error.message || 'Failed to sync teams')
      }
    } catch (error) {
      console.error('Error syncing teams:', error)
      toast.error('Error syncing teams. Please try again.')
    } finally {
      setGenerating(false)
    }
  }

  const generateWeeklyMatches = async () => {
    try {
      setGenerating(true)
      const response = await fetch('/api/production/generate-matches', {
        method: 'POST',
      })

      if (response.ok) {
        const result = await response.json()
        toast.success(
          `Created ${result.createdCount} matches, archived ${result.archivedCount} old matches`,
        )
        await fetchMatches()
      } else {
        const error = await response.json()
        toast.error(error.message || 'Failed to generate matches')
      }
    } catch (error) {
      console.error('Error generating matches:', error)
      toast.error('Error generating matches. Please try again.')
    } finally {
      setGenerating(false)
    }
  }

  const filtered = visible.filter(
    (m) =>
      (!region || region === m.region) &&
      (!priority || priority === (m.productionWorkflow?.priority ?? 'none')) &&
      (!missing || !m.faceitLobby) &&
      [
        m.title,
        m.team1External,
        m.team2External,
        m.opponent,
        ...[m.team, m.team1Internal, m.team2Internal].map((t) => typeof t === 'object' && t?.name),
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const rows = filtered.filter(
    (m) => !coverage || (m.productionWorkflow?.coverageStatus ?? 'none') === coverage,
  )
  if (loadError)
    return <ErrorState message="Could not load upcoming matches." onRetry={fetchMatches} />
  if (loading) return <div className="production-dashboard__loading">Loading matches...</div>
  return (
    <section className="pw">
      <div className="pw-head">
        <h2>Weekly View</h2>
        <ProductionWeekFilter week={week} weeks={weeks} setWeek={setWeek} />
        {canCreate && (
          <div className="pw-actions">
            <details className="pw-menu">
              <summary>
                <SlidersHorizontal size={15} /> Match tools <ChevronDown size={14} />
              </summary>
              <div>
                <button onClick={() => open('bulk')}>Bulk create</button>
                <button disabled={generating} onClick={syncTournamentTeams}>
                  Sync tournament teams
                </button>
                <button disabled={generating || saving.length > 0} onClick={generateWeeklyMatches}>
                  Generate this week
                </button>
                <small>Generation uses the current tournament week.</small>
              </div>
            </details>
            <Link className="pw-primary" href="/admin/collections/matches/create">
              <Plus size={15} />
              Add Match
            </Link>
          </div>
        )}
      </div>
      <div className="pw-tools">
        <label className="pw-search">
          <Search size={15} />
          <input
            type="search"
            value={search}
            placeholder="Search teams or opponents"
            aria-label="Search teams or opponents"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)}>
          <option value="">All regions</option>
          {regions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select
          aria-label="Priority"
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
        >
          <option value="">All priorities</option>
          {priorities.map((p) => (
            <option key={p} value={p}>
              {label(p)}
            </option>
          ))}
        </select>
        <details className="pw-menu">
          <summary aria-label="Additional filters">
            <SlidersHorizontal size={15} />
            {archived || missing ? 'Filtered' : ''}
          </summary>
          <div>
            <label>
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
              />{' '}
              Include archived
            </label>
            <label>
              <input
                type="checkbox"
                checked={missing}
                onChange={(e) => setMissing(e.target.checked)}
              />{' '}
              Missing lobby
            </label>
          </div>
        </details>
        <div className="pw-seg">
          {['', ...Object.keys(coverageNames)].map((key) => (
            <button
              key={key}
              className={`is-${key}`}
              aria-pressed={coverage === key}
              onClick={() => setCoverage(key)}
            >
              {key ? coverageNames[key as keyof typeof coverageNames] : 'All'}{' '}
              {
                filtered.filter(
                  (m) => !key || key === (m.productionWorkflow?.coverageStatus ?? 'none'),
                ).length
              }
            </button>
          ))}
        </div>
      </div>
      <div className="pw-panel">
        <div className="pw-line pw-cols">
          <span>Matchup</span>
          <span>Region</span>
          <span>Division</span>
          <span>Priority</span>
          <span>Lobby</span>
          <span>Coverage</span>
          <span />
        </div>
        {groupBySlot(rows).map(([slot, items]) => (
          <details className="pw-group" key={slot} open>
            <summary className="pw-slot">
              <ChevronDown size={15} />
              {localSlot(slot)}
              <span>
                {items.filter((m) => m.productionWorkflow?.coverageStatus === 'full').length} of{' '}
                {items.length} covered
              </span>
            </summary>
            {items.map((m) => {
              const url = lobbyUrl(m.faceitLobby)
              const busy = saving.includes(m.id)
              const pw = m.productionWorkflow
              return (
                <div key={m.id} className="pw-line">
                  <button className="pw-link" onClick={() => setEditing(m)} disabled={busy}>
                    {m.matchType && m.matchType !== 'team-match' ? (
                      m.title
                    ) : (
                      <MatchName match={m} />
                    )}
                    {pw?.isArchived && <small>Archived</small>}
                  </button>
                  <span>{m.region}</span>
                  <span>{m.league}</span>
                  <select
                    className={`pw-priority p-${pw?.priority}`}
                    value={pw?.priority || 'none'}
                    aria-label={`Priority for ${m.title}`}
                    disabled={busy}
                    onChange={(e) => save(m, { productionWorkflow: { priority: e.target.value } })}
                  >
                    {priorities.map((p) => (
                      <option key={p} value={p}>
                        {label(p)}
                      </option>
                    ))}
                  </select>
                  <div className="pw-actions">
                    {url && (
                      <a className="pw-link" href={url} target="_blank" rel="noreferrer">
                        FACEIT <ArrowUpRight size={13} />
                      </a>
                    )}
                    {m.faceitLobby ? (
                      <button
                        className="pw-link"
                        aria-label={`Copy lobby for ${m.title}`}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(m.faceitLobby!)
                            toast.success('Lobby copied')
                          } catch {
                            setEditing(m)
                          }
                        }}
                      >
                        {!url ? 'Copy code' : ''}
                        <Copy size={14} />
                      </button>
                    ) : (
                      <button className="pw-link" disabled={busy} onClick={() => setEditing(m)}>
                        + Add lobby
                      </button>
                    )}
                  </div>
                  <button
                    className="pw-link"
                    disabled={!!pw?.isArchived}
                    title="View crew assignments"
                    onClick={() => open('assignment', m)}
                  >
                    <Coverage status={pw?.coverageStatus} />
                  </button>
                  <button
                    className="pw-link"
                    disabled={busy}
                    aria-label={`Edit ${m.title}`}
                    onClick={() => setEditing(m)}
                  >
                    <Pencil size={15} />
                  </button>
                </div>
              )
            })}
          </details>
        ))}
        {!rows.length && <p className="pw-empty">No matches or events in this view.</p>}
      </div>
      {editing && (
        <MatchEditor
          match={editing}
          busy={saving.includes(editing.id)}
          onClose={() => setEditing(undefined)}
          save={(data) => save(editing, data)}
        />
      )}
    </section>
  )
}
