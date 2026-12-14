'use client'

import { useState, useEffect, useCallback, useRef } from 'react'

interface LeagueData {
  id: number
  name: string
  championshipId: string
  leagueId: string
  seasonId: string
  stageId?: string
}

interface SyncResult {
  standingsPending?: boolean
  lastSynced?: string
  success: boolean
  matchesUpdated?: number
  matchesCreated?: number
  error?: string
}

interface UseFaceitSyncOptions {
  teamId: number | string | undefined
  faceitTeamId: string | undefined
  leagueId: number | string | undefined
}

interface UseFaceitSyncReturn {
  // State
  syncing: boolean
  message: string
  error: boolean
  leagueData: LeagueData | null
  lastSynced: string | null
  
  // Actions
  sync: () => Promise<void>
  clearMessage: () => void
}

/**
 * Custom hook for FACEIT sync functionality
 * Extracts common logic from FaceitSyncButton for reuse
 */
export function useFaceitSync({
  teamId,
  faceitTeamId,
  leagueId,
}: UseFaceitSyncOptions): UseFaceitSyncReturn {
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [leagueData, setLeagueData] = useState<LeagueData | null>(null)
  const [lastSynced, setLastSynced] = useState<string | null>(null)

  const generation = useRef(0)
  useEffect(() => {
    const version = ++generation.current
    setLeagueData(null)
    setLastSynced(null)
    setMessage('')
    setError(false)
    setSyncing(false)
    if (!leagueId) return

    fetch(`/api/faceit-leagues/${leagueId}`)
      .then(res => {
        if (!res.ok) throw new Error('Could not load league settings')
        return res.json()
      })
      .then(data => { if (generation.current === version) setLeagueData(data) })
      .catch(err => {
        if (generation.current !== version) return
        setMessage(err.message)
        setError(true)
      })
    if (teamId) {
      fetch(`/api/faceit-seasons?where[team][equals]=${teamId}&where[faceitLeague][equals]=${leagueId}&where[isActive][equals]=true&limit=1&depth=0`)
        .then(res => res.json())
        .then(data => { if (generation.current === version) setLastSynced(data.docs?.[0]?.lastSynced ?? null) })
        .catch(() => {}) // The timestamp is optional.
    }
    return () => { ++generation.current }
  }, [leagueId, teamId, faceitTeamId])

  // Sync function
  const sync = useCallback(async () => {
    // Validation
    const missing: string[] = []
    if (!teamId) missing.push('Team must be saved first')
    if (!faceitTeamId) missing.push('FaceIt Team ID is required')
    if (!leagueData) missing.push('League data not loaded')

    if (missing.length > 0) {
      setMessage(`Error: ${missing.join(' • ')}`)
      setError(true)
      return
    }

    const version = ++generation.current
    try {
      setSyncing(true)
      setMessage('Syncing with FaceIt API...')
      setError(false)

      const response = await fetch(`/api/faceit/sync/${teamId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          faceitTeamId,
          championshipId: leagueData!.championshipId,
          leagueId: leagueData!.leagueId,
          seasonId: leagueData!.seasonId,
          stageId: leagueData!.stageId,
        }),
      })

      const result: SyncResult = await response.json()

      if (generation.current !== version) return
      if (result.success) {
        setMessage(result.standingsPending
          ? 'Fixtures synced. FACEIT has not published standings for this division yet.'
          : `✓ Sync successful! Updated ${result.matchesUpdated || 0} matches, created ${result.matchesCreated || 0} new matches.`
        )
        setError(false)
        if (result.lastSynced) setLastSynced(result.lastSynced)
      } else {
        setMessage(`✗ Sync failed: ${result.error || 'Unknown error'}`)
        setError(true)
      }
    } catch (err: any) {
      if (generation.current !== version) return
      setMessage(`✗ Error: ${err.message || 'Failed to sync'}`)
      setError(true)
    } finally {
      if (generation.current === version) setSyncing(false)
    }
  }, [teamId, faceitTeamId, leagueData])

  const clearMessage = useCallback(() => {
    setMessage('')
    setError(false)
  }, [])

  return {
    syncing,
    message,
    error,
    leagueData,
    lastSynced,
    sync,
    clearMessage,
  }
}
