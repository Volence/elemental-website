'use client'

import { formatScrimDate } from '@/components/ScrimShared/date'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useStats } from '@/components/ScrimShared/useStats'
import { requestDelete } from '@/utilities/requestDelete'
import { DialogA11y } from '@/admin-kit'
import { Search, Trash2, ChevronRight, Edit3, Users, X, BarChart3 } from 'lucide-react'
import ScrimAnalyticsTabs from '@/components/ScrimAnalyticsTabs'
import { ScrimBreadcrumbs } from '@/components/ScrimShared'
import { canUploadScrims } from '@/components/ScrimAnalyticsTabs/access'
import { canOpenTeam, mapResult, mapScore, scrimHref } from '@/components/ScrimShared/perspective'
import { useAccess } from '@/access/useAccess'

interface ScrimMap {
  id: number
  name: string
  mapDataId: number | null
  opponent: string | null
  score: string | null
  result: 'win' | 'loss' | 'draw' | null
  estimated?: boolean
}

interface Scrim {
  id: number
  name: string
  date: string
  createdAt: string
  creatorEmail: string
  canDelete: boolean
  canRename: boolean
  teamName: string | null
  teamName2: string | null
  payloadTeamId: number | null
  payloadTeamId2: number | null
  opponentName: string | null
  mapCount: number
  maps: ScrimMap[]
}

interface TeamSummary {
  teamId: number | null
  externalTeamName?: string | null
  name: string
  count: number
  lastPlayed: string
}

type ScrimEntry = { scrim: Scrim; viewingAsTeam2: boolean }

/* ─── Result color mapping ─── */
const RESULT_INFO: Record<string, { cls: string; label: string }> = {
  win: { cls: 'scrim-map-row__result--win', label: 'W' },
  loss: { cls: 'scrim-map-row__result--loss', label: 'L' },
  draw: { cls: 'scrim-map-row__result--draw', label: 'D' },
}

const teamKeyOf = (t: TeamSummary) =>
  t.teamId != null ? `t${t.teamId}` : t.externalTeamName ? `x${t.externalTeamName}` : 'other'

type ScrimPage = { scrims: Scrim[]; pagination: { total: number; totalPages: number } }

function TeamScrims({ team, renderCard }: {
  team: TeamSummary
  renderCard: (scrim: Scrim, viewingAsTeam2: boolean) => React.ReactNode
}) {
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ page: String(page), limit: '10' })
  if (team.teamId != null) params.set('teamId', String(team.teamId))
  else if (team.externalTeamName) params.set('externalTeam', team.externalTeamName)
  const { loading, error, data, retry } = useStats<ScrimPage>(`/api/scrims?${params}`)
  if (loading) return <div className="scrim-loading">Loading scrims…</div>
  if (error || !data) return <p role="alert">{error} <button className="kit-btn" onClick={retry}>Retry</button></p>
  const pages = data.pagination.totalPages
  return (
    <>
      <div className="scrim-team-group__scrims">
        {data.scrims.map(s => renderCard(s, s.payloadTeamId2 === team.teamId && team.teamId != null))}
        {!data.scrims.length && <p>No scrims</p>}
      </div>
      {(pages > 1 || page > 1) && (
        <nav className="kit-pagination" aria-label={`${team.name} scrims`}>
          <button className="kit-btn" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="kit-btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </nav>
      )}
    </>
  )
}

/**
 * Admin view - list of uploaded scrims.
 * Browse mode (no search): collapsed team rows; expanding one lazily loads its
 * last 10 scrims. Search mode: flat list grouped by team across all matches.
 * Accessible at /admin/scrims.
 */
export default function ScrimListView() {
  const { access: scrimListAccess, loading: accessLoading, refresh } = useAccess()
  const canUpload = canUploadScrims(scrimListAccess)
  // Browse mode: collapsed team rows + lazily-loaded scrims per team.
  const [expandedTeams, setExpandedTeams] = useState<Set<string>>(new Set())
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchText.trim()), 300)
    return () => clearTimeout(timer)
  }, [searchText])

  const isSearching = !!debouncedSearch
  const { data, error, loading, retry } = useStats<ScrimPage | { teams: TeamSummary[]; total: number }>(
    isSearching ? `/api/scrims?${new URLSearchParams({ limit: 'all', search: debouncedSearch })}` : '/api/scrim-teams',
  )
  const teams = data && 'teams' in data ? data.teams : []
  const scrims = data && 'scrims' in data ? data.scrims : []
  const total = data && 'teams' in data ? data.total : data?.pagination.total ?? 0
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Opponent rename state
  const [editingOpponentScrimId, setEditingOpponentScrimId] = useState<number | null>(null)
  const [opponentInput, setOpponentInput] = useState('')
  const [opponentSuggestions, setOpponentSuggestions] = useState<string[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [savingOpponent, setSavingOpponent] = useState(false)
  const opponentInputRef = useRef<HTMLInputElement>(null)
  const suggestionsRef = useRef<HTMLDivElement>(null)
  const opponentDebounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Fetch opponent suggestions
  const fetchOpponentSuggestions = useCallback(async (q: string) => {
    try {
      const res = await fetch(`/api/scrim-opponents?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      setOpponentSuggestions(data.opponents ?? [])
      setShowSuggestions(true)
    } catch {
      setOpponentSuggestions([])
    }
  }, [])

  // Handle opponent input change with debounce
  const handleOpponentInputChange = useCallback((val: string) => {
    setOpponentInput(val)
    if (opponentDebounce.current) clearTimeout(opponentDebounce.current)
    opponentDebounce.current = setTimeout(() => {
      fetchOpponentSuggestions(val)
    }, 200)
  }, [fetchOpponentSuggestions])

  // Save opponent name
  const saveOpponentName = useCallback(async (scrimId: number, name: string) => {
    setSavingOpponent(true)
    try {
      setActionError(null)
      const res = await fetch('/api/scrim-rename', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scrimId, opponentName: name }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? body?.message ?? 'Could not rename opponent.')
      }
      setEditingOpponentScrimId(null)
      retry()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not rename opponent.')
    } finally {
      setSavingOpponent(false)
      setShowSuggestions(false)
    }
  }, [retry])

  // Start editing opponent
  const startEditingOpponent = useCallback((scrim: Scrim) => {
    setEditingOpponentScrimId(scrim.id)
    // Pre-fill with current override or first map's opponent
    const current = scrim.opponentName ?? scrim.maps[0]?.opponent ?? ''
    setOpponentInput(current)
    fetchOpponentSuggestions(current)
    setTimeout(() => opponentInputRef.current?.focus(), 50)
  }, [fetchOpponentSuggestions])

  // Close suggestions on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (
        suggestionsRef.current &&
        !suggestionsRef.current.contains(e.target as Node) &&
        opponentInputRef.current &&
        !opponentInputRef.current.contains(e.target as Node)
      ) {
        setShowSuggestions(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const toggleTeam = (t: TeamSummary) => {
    const key = teamKeyOf(t)
    setExpandedTeams(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const handleDelete = (scrimId: number) => {
    setActionError(null)
    setConfirmDeleteId(scrimId)
  }

  const executeDelete = async () => {
    if (confirmDeleteId === null) return
    const id = confirmDeleteId
    setDeleting(id)
    setConfirmDeleteId(null)
    const message = await requestDelete(`/api/scrims?id=${id}`)
    if (message) setActionError(message)
    else retry()
    setDeleting(null)
  }

  // A single scrim card (header row + expandable map list). Shared by both views.
  const renderScrimCard = (scrim: Scrim, viewingAsTeam2: boolean) => {
    const isExpanded = expandedId === scrim.id

    const teamId = viewingAsTeam2 ? scrim.payloadTeamId2 : scrim.payloadTeamId
    const teamName = viewingAsTeam2 ? scrim.teamName2 : scrim.teamName
    const effectiveOpponent = viewingAsTeam2
      ? (scrim.teamName ?? scrim.maps[0]?.opponent ?? 'Unknown')
      : (scrim.teamName2 ?? scrim.opponentName ?? scrim.maps[0]?.opponent ?? 'Unknown')

    const record = scrim.maps.reduce(
      (acc, m) => {
        const result = mapResult(m.result, viewingAsTeam2)
        if (result === 'win') acc.wins++
        else if (result === 'loss') acc.losses++
        else if (result === 'draw') acc.draws++
        return acc
      },
      { wins: 0, losses: 0, draws: 0 },
    )

    return (
      <div
        key={scrim.id}
        className={`scrim-card ${isExpanded ? 'scrim-card--expanded' : ''}`}
      >
        {/* Scrim header row */}
        <div
          onClick={() => setExpandedId(isExpanded ? null : scrim.id)}
          className="scrim-card__row"
          style={{ cursor: 'pointer' }}
        >
          <div className="scrim-card__info">
            <ChevronRight
              size={12}
              className={`scrim-card__expand-icon ${isExpanded ? 'scrim-card__expand-icon--open' : ''}`}
            />
            <div>
              <div className="scrim-card__title">
                <button type="button" className="scrim-card__toggle" aria-expanded={isExpanded}>{scrim.name}</button>{' '}
                <a
                  href={scrimHref(scrim.id, teamId)}
                  onClick={(e) => e.stopPropagation()}
                  style={{ fontSize: 12, fontWeight: 500, color: '#67e8f9', textDecoration: 'none', marginLeft: 6 }}
                >
                  open →
                </a>
              </div>
              <div className="scrim-card__meta">
                <span>{formatScrimDate(scrim.date, true)}</span>
                <span className="scrim-dot" />
                <span className="scrim-card__maps-count">
                  {scrim.mapCount} map{scrim.mapCount !== 1 ? 's' : ''}
                </span>
                {teamName && (
                  <>
                    <span className="scrim-dot" />
                    <span className="scrim-card__team-badge">{teamName}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="scrim-card__actions">
            <span className="scrim-card__creator">
              {scrim.creatorEmail.split('@')[0]}
            </span>
            {scrim.canDelete && <button
              onClick={(e) => { e.stopPropagation(); handleDelete(scrim.id) }}
              disabled={deleting === scrim.id}
              className="scrim-card__delete-btn"
              title="Delete scrim"
            >
              <Trash2 size={14} />
            </button>}
          </div>
        </div>

        {/* Expanded map list */}
        {isExpanded && (
          <div className="scrim-expanded">
            {/* Opponent name + inline edit */}
            <div className="scrim-expanded-meta">
              <span className="scrim-expanded-meta__label">Opponent:</span>
              {editingOpponentScrimId === scrim.id ? (
                <div className="scrim-opponent-edit">
                  <input
                    ref={opponentInputRef}
                    type="text"
                    value={opponentInput}
                    onChange={(e) => handleOpponentInputChange(e.target.value)}
                    onFocus={() => setShowSuggestions(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        saveOpponentName(scrim.id, opponentInput)
                      } else if (e.key === 'Escape') {
                        setEditingOpponentScrimId(null)
                        setShowSuggestions(false)
                      }
                    }}
                    aria-label="Opponent name"
                    placeholder="Type opponent name..."
                    disabled={savingOpponent}
                    className="scrim-opponent-edit__input"
                  />
                  <button className="kit-btn" disabled={savingOpponent} onClick={() => saveOpponentName(scrim.id, opponentInput)}>Save</button>
                  <button className="kit-btn" disabled={savingOpponent} onClick={() => setEditingOpponentScrimId(null)}>Cancel</button>
                  {showSuggestions && opponentSuggestions.length > 0 && (
                    <div ref={suggestionsRef} className="scrim-opponent-edit__suggestions">
                      {opponentSuggestions.map((name) => (
                        <button
                          key={name}
                          onClick={() => {
                            setOpponentInput(name)
                            saveOpponentName(scrim.id, name)
                          }}
                          className="scrim-opponent-edit__suggestion"
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <span className={`scrim-expanded-meta__value ${(viewingAsTeam2 || scrim.opponentName) ? 'scrim-expanded-meta__value--highlighted' : ''}`}>
                    {effectiveOpponent}
                    {scrim.opponentName && (
                      <span className="scrim-expanded-meta__label" style={{ marginLeft: '6px' }}>✓ renamed</span>
                    )}
                  </span>
                  {scrim.canRename && <button
                    onClick={(e) => { e.stopPropagation(); startEditingOpponent(scrim) }}
                    title="Rename opponent"
                    className="scrim-opponent-edit__cancel-btn"
                  >
                    <Edit3 size={12} />
                  </button>}
                </>
              )}
            </div>

            {/* Quick record summary */}
            {(record.wins > 0 || record.losses > 0 || record.draws > 0) && (
              <div className="scrim-expanded-meta">
                <span className="scrim-expanded-meta__label">Record:</span>
                <div className="scrim-record">
                  {record.wins > 0 && <span className="scrim-record__win">{record.wins}W</span>}
                  {record.losses > 0 && <span className="scrim-record__loss">{record.losses}L</span>}
                  {record.draws > 0 && <span className="scrim-record__draw">{record.draws}D</span>}
                </div>
              </div>
            )}

            {scrim.maps.length === 0 ? (
              <p className="scrim-expanded-meta__label" style={{ padding: '12px 0', textAlign: 'center' }}>
                No maps found
              </p>
            ) : (
              <div className="scrim-expanded__maps">
                {scrim.maps.map((map) => {
                  const effectiveResult = mapResult(map.result, viewingAsTeam2)
                  const effectiveScore = mapScore(map.score, viewingAsTeam2)
                  const effectiveMapOpponent = viewingAsTeam2
                    ? (scrim.teamName ?? map.opponent)
                    : map.opponent
                  const resultInfo = effectiveResult ? RESULT_INFO[effectiveResult] : null

                  return (
                    <a
                      key={map.id}
                      href={map.mapDataId ? `/admin/scrim-map?mapId=${map.mapDataId}` : undefined}
                      className="scrim-map-row"
                    >
                      <div className="scrim-map-row__info">
                        <span className="scrim-map-row__name">{map.name}</span>
                        {effectiveMapOpponent && (
                          <span className="scrim-map-row__opponent">vs {effectiveMapOpponent}</span>
                        )}
                        {effectiveScore && resultInfo && (
                          <div className="scrim-map-row__score-group"
                            title={map.estimated ? 'Estimated - match ended without a final score record' : undefined}
                          >
                            <span className={`scrim-map-row__score ${map.estimated ? 'scrim-stat--highlight' : ''}`}>
                              {map.estimated ? '~' : ''}{effectiveScore}
                            </span>
                            <span className={`scrim-map-row__result ${resultInfo.cls}`}>
                              {resultInfo.label}
                            </span>
                            {map.estimated && (
                              <span className="scrim-est-badge">est</span>
                            )}
                          </div>
                        )}
                      </div>
                      {map.mapDataId ? (
                        <span className="scrim-map-row__view-link">View Stats →</span>
                      ) : (
                        <span className="scrim-expanded-meta__label">No data</span>
                      )}
                    </a>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  // Search mode groups every matching scrim by team (dual-team scrims appear
  // under both, perspective-flipped).
  const renderSearchGroups = () => {
    const teamGroups = new Map<string, ScrimEntry[]>()
    for (const s of scrims) {
      const primary = s.payloadTeamId == null || canOpenTeam(scrimListAccess, s.payloadTeamId)
      if (primary) {
        const key = s.teamName ?? 'Other'
        const group = teamGroups.get(key) ?? []
        group.push({ scrim: s, viewingAsTeam2: false })
        teamGroups.set(key, group)
      }
      if (s.teamName2 && (!primary || s.teamName2 !== s.teamName) && canOpenTeam(scrimListAccess, s.payloadTeamId2)) {
        const key2 = s.teamName2
        const group2 = teamGroups.get(key2) ?? []
        group2.push({ scrim: s, viewingAsTeam2: true })
        teamGroups.set(key2, group2)
      }
    }
    const sortedKeys = [...teamGroups.keys()].sort((a, b) => {
      if (a === 'Other') return 1
      if (b === 'Other') return -1
      return a.localeCompare(b)
    })
    return sortedKeys.map((teamKey) => {
      const teamEntries = teamGroups.get(teamKey)!
      const firstEntry = teamEntries[0]
      const firstScrim = firstEntry?.scrim
      const teamIdForLink = firstEntry?.viewingAsTeam2 && firstScrim?.payloadTeamId2
        ? firstScrim.payloadTeamId2
        : firstScrim?.payloadTeamId ?? null
      const teamHref = teamIdForLink ? `/admin/scrim-team?teamId=${teamIdForLink}` : null
      return (
        <div key={teamKey} className="scrim-team-group">
          <div className="scrim-team-group__header">
            {teamHref ? (
              <a href={teamHref} className="scrim-team-group__name">
                {teamKey} →
              </a>
            ) : (
              <h2 className="scrim-team-group__name">{teamKey}</h2>
            )}
            <span className="scrim-team-group__count">
              {teamEntries.length} scrim{teamEntries.length !== 1 ? 's' : ''}
            </span>
          </div>
          <div className="scrim-team-group__scrims">
            {teamEntries.map(({ scrim, viewingAsTeam2 }) => renderScrimCard(scrim, viewingAsTeam2))}
          </div>
        </div>
      )
    })
  }

  // Browse mode renders collapsed team rows; expanding one shows its scrims.
  const renderTeamRows = () =>
    teams.map((t) => {
      const key = teamKeyOf(t)
      const isOpen = expandedTeams.has(key)
      return (
        <div key={key} className={`scrim-team-row ${isOpen ? 'scrim-team-row--open' : ''}`}>
          <div
            className="scrim-team-row__header"
            onClick={() => toggleTeam(t)}
            style={{ cursor: 'pointer' }}
          >
            <ChevronRight
              size={14}
              className={`scrim-team-row__chevron ${isOpen ? 'scrim-team-row__chevron--open' : ''}`}
            />
            <button type="button" className="scrim-team-row__name" aria-expanded={isOpen}>{t.name}</button>
            <span className="scrim-team-row__meta">
              <span className="scrim-team-row__last">Last {formatScrimDate(t.lastPlayed)}</span>
              <span className="scrim-dot" />
              <span className="scrim-team-row__count">
                {t.count} scrim{t.count !== 1 ? 's' : ''}
              </span>
            </span>
            {t.teamId != null && (
              <a
                href={`/admin/scrim-team?teamId=${t.teamId}`}
                className="scrim-team-row__link"
                onClick={(e) => e.stopPropagation()}
              >
                View team →
              </a>
            )}
          </div>
          {isOpen && (
            <div className="scrim-team-row__body">
              <TeamScrims team={t} renderCard={renderScrimCard} />
            </div>
          )}
        </div>
      )
    })

  const isEmpty = isSearching ? scrims.length === 0 : teams.length === 0

  return (
    <>
    <ScrimAnalyticsTabs activeTab="scrims" />
    <div className="scrim-page scrim-browser">
      <div className="scrim-page__container">
        <ScrimBreadcrumbs items={[{ label: 'Scrim Analytics', href: '/admin/scrim-dashboard' }, { label: 'Scrims' }]} />
        {/* Header */}
        <div className="scrim-page__header">
          <div>
            <h1 className="scrim-page__title">Scrims</h1>
            <p className="scrim-page__subtitle">
              {loading ? 'Loading…' : `${total} scrim${total !== 1 ? 's' : ''} uploaded`}
            </p>
          </div>
          {canUpload && (
            <Link href="/admin/scrim-upload" className="scrim-upload-btn">
              + Upload Scrim
            </Link>
          )}
        </div>

        {/* Search Bar */}
        <div className="scrim-search">
          <div className="scrim-search__input-wrapper">
            <Search size={14} className="scrim-search__icon" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              aria-label="Search scrims"
              placeholder="Search scrims..."
              className="scrim-search__input"
            />
          </div>
          {searchText && (
            <button onClick={() => setSearchText('')} className="scrim-search__clear">
              <X size={14} /> Clear
            </button>
          )}
        </div>

        {loading || (isSearching && !scrimListAccess && accessLoading) ? (
          <div className="scrim-loading">
            Loading scrims…
          </div>
        ) : error ? (
          <div role="alert">{error} <button className="kit-btn" onClick={retry}>Retry</button></div>
        ) : isSearching && !scrimListAccess ? (
          <div role="alert">Could not load your permissions. <button className="kit-btn" onClick={refresh}>Retry</button></div>
        ) : isEmpty ? (
          <div className="scrim-empty">
            <div className="scrim-empty__icon"><BarChart3 size={40} /></div>
            <p className="scrim-empty__title">
              {isSearching ? 'No scrims match your search' : 'No scrims uploaded yet'}
            </p>
            <p className="scrim-empty__hint">
              {isSearching ? 'Try a different search term' : 'Upload ScrimTime log files to get started'}
            </p>
          </div>
        ) : isSearching ? (
          renderSearchGroups()
        ) : (
          <div className="scrim-team-list">{renderTeamRows()}</div>
        )}
      </div>

      {/* Delete confirmation modal */}
      {confirmDeleteId !== null && (
        <div className="scrim-modal-backdrop" onClick={() => setConfirmDeleteId(null)} role="presentation">
<DialogA11y onClose={() => setConfirmDeleteId(null)} />
          <div
 className="scrim-modal"
 role="dialog"
 aria-modal="true"
 onClick={(e) => e.stopPropagation()}>
            <div className="scrim-modal__header">
              <div className="scrim-modal__icon scrim-modal__icon--danger">
                <Trash2 size={18} />
              </div>
              <div>
                <h3 className="scrim-modal__title">Delete Scrim</h3>
                <p className="scrim-modal__subtitle">This action cannot be undone</p>
              </div>
            </div>
            <p className="scrim-modal__body">
              Are you sure you want to delete this scrim and all its data? This includes all map stats, player records, and analytics.
            </p>
            <div className="scrim-modal__actions">
              <button onClick={() => setConfirmDeleteId(null)} className="scrim-modal__btn scrim-modal__btn--cancel">
                Cancel
              </button>
              <button onClick={executeDelete} className="scrim-modal__btn scrim-modal__btn--danger">
                Delete Scrim
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error toast */}
      {actionError && (
        <div role="alert" onClick={() => setActionError(null)} className="scrim-toast scrim-toast--error">
          <X size={14} />
          {actionError}
        </div>
      )}
    </div>
    </>
  )
}
