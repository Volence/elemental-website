'use client'

import React, { useState, useEffect } from 'react'

interface Standing {
  season: string
  rank: number | null
  tied?: boolean
  totalTeams: number
  record: string
  wins: number
  losses: number
  ties?: number
  points: number
  division: string
  region: string
  lastSynced?: string
}

interface Match {
  id: number
  date: string
  opponent: string
  result?: 'win' | 'loss' | 'pending' | 'draw'
  score?: string
  elmtScore?: number
  opponentScore?: number
  roomLink?: string
  faceitRoomId?: string
  isPlayoff?: boolean
}

interface PlayoffData {
  season: string
  record: string
  wins: number
  losses: number
  eliminated: boolean
  division: string
  region: string
}

interface CompetitiveSectionProps {
  teamId: number
}

export default function CompetitiveSection({ teamId }: CompetitiveSectionProps) {
  const [standing, setStanding] = useState<Standing | null>(null)
  const [playoff, setPlayoff] = useState<PlayoffData | null>(null)
  const [scheduledMatches, setScheduledMatches] = useState<Match[]>([])
  const [recentResults, setRecentResults] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showPastMatches, setShowPastMatches] = useState(false)
  const [withdrawn, setWithdrawn] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const read = async (path: string) => {
      const response = await fetch(`/api/faceit/${path}/${teamId}`, { signal: controller.signal })
      if (!response.ok) throw new Error(path)
      return response.json()
    }
    setLoading(true)
    Promise.allSettled([read('standings'), read('matches')]).then(([table, games]) => {
      if (controller.signal.aborted) return
      const data = table.status === 'fulfilled' ? table.value : null
      const matches = games.status === 'fulfilled' ? games.value : null
      const visible = (match: Match) => match.opponent?.toUpperCase() !== 'BYE'
      setStanding(data?.currentSeason ?? null)
      setWithdrawn(!!data?.withdrawn)
      setPlayoff(data?.playoff ?? null)
      setScheduledMatches((matches?.scheduled || []).filter(visible))
      setRecentResults((matches?.results || []).filter(visible))
      setError(!data ? 'Standings are temporarily unavailable.' : !matches ? 'Matches are temporarily unavailable.' : null)
      setLoading(false)
    })
    return () => controller.abort()
  }, [teamId])

  if (loading) {
    return (
      <div className="competitive-section">
        <div className="competitive-header">
          <h2>🏆 FaceIt Competitive</h2>
        </div>
        <div className="loading">Loading competitive data...</div>
      </div>
    )
  }

  if (!standing && !playoff && !scheduledMatches.length && !recentResults.length) {
    return null // Don't show section if no data at all
  }

  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZoneName: 'short',
    })
  }

  return (
    <section className="mb-8">
      <div className="bg-gradient-to-br from-slate-800/50 to-slate-900/50 rounded-xl border border-cyan-500/20 overflow-hidden backdrop-blur-sm hover:border-cyan-500/40 transition-all">
        <div className="p-6 border-b border-cyan-500/20">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold text-white flex items-center gap-2">
              🏆 FaceIt Competitive
            </h2>
            <div className="px-3 py-1 bg-cyan-500/20 border border-cyan-500/30 rounded-md text-sm font-medium text-cyan-300">
              {standing?.season || playoff?.season || 'Matches'}
            </div>
          </div>
        </div>

        {error && <p className="px-6 py-3 text-sm text-slate-300">{error}</p>}
        {/* Current Season Standings */}
        {standing && withdrawn && (
        <div className="p-6">
          <div className="p-4 bg-slate-500/10 border border-slate-500/30 rounded-lg text-sm text-slate-300">
            <span className="font-semibold text-white">Withdrawn</span> from {standing.season}. Past seasons are below.
          </div>
        </div>
        )}

        {standing && !withdrawn && (
        <div className="p-6">
          <div className="grid grid-cols-2 gap-6">
            <div>
              <div className="text-sm text-slate-400 uppercase tracking-wide mb-1">Rank</div>
              <div className="text-3xl font-bold text-white">
                {standing.rank ? (standing.tied ? 'Tied ' : '') + standing.rank : 'Pending'} {standing.rank != null && standing.totalTeams != null && <span className="text-lg text-slate-400 font-normal">of {standing.totalTeams}</span>}
              </div>
            </div>
            <div>
              <div className="text-sm text-slate-400 uppercase tracking-wide mb-1">Record</div>
              <div className="text-3xl font-bold text-white">{standing.record}</div>
            </div>
          </div>
        </div>
        )}

        {/* Playoff Section */}
        {playoff && !withdrawn && (() => {
          const playoffUpcoming = scheduledMatches.filter(m => m.isPlayoff)
          const playoffResults = recentResults.filter(m => m.isPlayoff)

          return (
          <div className="px-6 pb-4">
            <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-lg">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-amber-300">Playoffs</h3>
                <div className="flex items-center gap-3">
                  <span className="text-2xl font-bold text-white">{playoff.record}</span>
                  {playoff.eliminated ? (
                    <span className="px-3 py-1 bg-red-500/20 border border-red-500/30 rounded-md text-sm font-semibold text-red-300">
                      Eliminated
                    </span>
                  ) : (
                    <span className="px-3 py-1 bg-green-500/20 border border-green-500/30 rounded-md text-sm font-semibold text-green-300">
                      Active
                    </span>
                  )}
                </div>
              </div>

              {/* Upcoming Playoff Matches */}
              {playoffUpcoming.length > 0 && (
                <div className="mt-4 space-y-2">
                  {playoffUpcoming.map((match) => (
                    <div
                      key={match.id}
                      className="flex items-center justify-between p-3 bg-amber-500/5 rounded-lg border border-amber-500/20"
                    >
                      <div className="flex-1">
                        <div className="text-sm text-amber-200/60">{formatDate(match.date)}</div>
                        <div className="font-semibold mt-1 text-white">
                          vs {match.opponent}
                        </div>
                      </div>
                      {match.roomLink && (
                        <a
                          href={match.roomLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-4 py-2 bg-amber-500/10 hover:bg-amber-500/20 border-2 border-amber-500/40 hover:border-amber-500 rounded-md text-sm font-medium text-amber-300 transition-all hover:shadow-[0_0_15px_rgba(245,158,11,0.2)]"
                        >
                          Match Room
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Past Playoff Matches */}
              {playoffResults.length > 0 && (
                <div className="mt-3 space-y-2">
                  {playoffResults.map((match) => (
                    <div
                      key={match.id}
                      className={`flex items-center justify-between p-3 rounded-lg border ${
                        match.result === 'win'
                          ? 'bg-green-500/5 border-green-500/20'
                          : match.result === 'loss' ? 'bg-red-500/5 border-red-500/20' : 'border-slate-500/20'
                      }`}
                    >
                      <div className="flex-1">
                        {match.date && (
                          <div className="text-sm text-slate-400">{formatDate(match.date)}</div>
                        )}
                        <div className={`font-semibold text-white ${match.date ? 'mt-1' : ''}`}>
                          vs {match.opponent}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {match.result === 'win' && (
                          <span className="px-3 py-1 bg-green-500/20 border border-green-500/30 rounded-md text-sm font-semibold text-green-300">
                            W{match.elmtScore != null && match.opponentScore != null &&
                              !(match.elmtScore === 1 && match.opponentScore === 0) &&
                              ` ${match.elmtScore}-${match.opponentScore}`}
                          </span>
                        )}
                        {match.result === 'draw' && <span className="text-slate-300">Draw {match.score}</span>}
                        {match.result === 'pending' && <span className="text-slate-300">Score pending</span>}
                        {match.result === 'loss' && (
                          <span className="px-3 py-1 bg-red-500/20 border border-red-500/30 rounded-md text-sm font-semibold text-red-300">
                            L{match.elmtScore != null && match.opponentScore != null &&
                              !(match.elmtScore === 0 && match.opponentScore === 1) &&
                              ` ${match.elmtScore}-${match.opponentScore}`}
                          </span>
                        )}
                        {match.roomLink && (
                          <a
                            href={match.roomLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1 bg-slate-700/50 hover:bg-slate-700 border border-slate-600 rounded-md text-xs font-medium text-slate-300 transition-colors"
                          >
                            Room
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          )
        })()}

        {/* Upcoming Matches (regular season) */}
        {scheduledMatches.filter(m => !playoff || !m.isPlayoff).length > 0 && (
          <div className="px-6 pb-6">
            <h3 className="text-lg font-semibold text-white mb-3">Upcoming Matches</h3>
            <div className="space-y-2">
              {scheduledMatches.filter(m => !playoff || !m.isPlayoff).map((match) => (
                  <div
                    key={match.id}
                    className="flex items-center justify-between p-4 bg-slate-800/50 rounded-lg border transition-all border-cyan-500/20 hover:border-cyan-500/40 hover:shadow-[0_0_15px_rgba(6,182,212,0.1)]"
                  >
                    <div className="flex-1">
                      <div className="text-sm text-slate-400">{formatDate(match.date)}</div>
                      <div className="font-semibold mt-1 text-white">
                        vs {match.opponent}
                      </div>
                    </div>
                    {match.roomLink && (
                      <a
                        href={match.roomLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 bg-cyan-500/10 hover:bg-cyan-500/20 border-2 border-cyan-500/50 hover:border-cyan-500 rounded-md text-sm font-medium text-cyan-300 transition-all hover:shadow-[0_0_15px_rgba(6,182,212,0.3)]"
                      >
                        Match Room
                      </a>
                    )}
                  </div>
              ))}
            </div>
          </div>
        )}

        {/* Past Matches - Collapsible (regular season only, playoff results shown above) */}
        {recentResults.filter(m => !playoff || !m.isPlayoff).length > 0 && (
          <div className="px-6 pb-6">
            <button
              className="flex items-center gap-2 text-lg font-semibold text-white mb-3 hover:text-cyan-300 transition-colors"
              onClick={() => setShowPastMatches(!showPastMatches)}
            >
              <span className="transform transition-transform" style={{ transform: showPastMatches ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                ▶
              </span>
              Past Matches ({recentResults.filter(m => !playoff || !m.isPlayoff).length})
            </button>
            {showPastMatches && (
              <div className="space-y-2">
                {recentResults.filter(m => !playoff || !m.isPlayoff).map((match) => (
                    <div
                      key={match.id}
                      className={`flex items-center justify-between p-4 bg-slate-800/50 rounded-lg border transition-colors ${
                        match.result === 'win'
                          ? 'border-green-500/20 hover:border-green-500/40'
                          : match.result === 'loss' ? 'border-red-500/20 hover:border-red-500/40' : 'border-slate-500/20'
                      }`}
                    >
                      <div className="flex-1">
                        {match.date && (
                          <div className="text-sm text-slate-400">{formatDate(match.date)}</div>
                        )}
                        <div className={`font-semibold text-white ${match.date ? 'mt-1' : ''}`}>
                          vs {match.opponent}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {match.result === 'win' && (
                          <span className="px-3 py-1 bg-green-500/20 border border-green-500/30 rounded-md text-sm font-semibold text-green-300">
                            ✓ WIN{match.elmtScore != null && match.opponentScore != null &&
                              !(match.elmtScore === 1 && match.opponentScore === 0) &&
                              ` ${match.elmtScore}-${match.opponentScore}`}
                          </span>
                        )}
                        {match.result === 'draw' && <span className="text-slate-300">Draw {match.score}</span>}
                        {match.result === 'pending' && <span className="text-slate-300">Score pending</span>}
                        {match.result === 'loss' && (
                          <span className="px-3 py-1 bg-red-500/20 border border-red-500/30 rounded-md text-sm font-semibold text-red-300">
                            ✗ LOSS{match.elmtScore != null && match.opponentScore != null &&
                              !(match.elmtScore === 0 && match.opponentScore === 1) &&
                              ` ${match.elmtScore}-${match.opponentScore}`}
                          </span>
                        )}
                        {match.roomLink && (
                          <a
                            href={match.roomLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1 bg-slate-700/50 hover:bg-slate-700 border border-slate-600 rounded-md text-xs font-medium text-slate-300 transition-colors"
                          >
                            Room
                          </a>
                        )}
                      </div>
                    </div>
                ))}
              </div>
            )}
          </div>
        )}

      </div>
    </section>
  )
}
