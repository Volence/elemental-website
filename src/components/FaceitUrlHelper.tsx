'use client'

import React, { useState } from 'react'
import { useForm } from '@payloadcms/ui'
import { parseFaceitUrl, isValidFaceitId } from '@/utilities/faceitUrlParser'
import { AlertTriangle, CheckCircle, ClipboardList, Lightbulb, Link, Search, XCircle } from 'lucide-react'

/**
 * FaceIt URL Helper Component
 * 
 * Makes it easy to fill in FaceIt season data by pasting URLs instead of manually entering IDs.
 * Auto-fetches the Championship ID from the FACEIT API after extracting other IDs.
 */
const FaceitUrlHelper: React.FC = () => {
  const [url, setUrl] = useState('')
  const [error, setError] = useState<React.ReactNode>('')
  const [success, setSuccess] = useState<React.ReactNode>('')
  const lookup = React.useRef(0)
  const [championshipStatus, setChampionshipStatus] = useState<React.ReactNode>('')
  const { dispatchFields } = useForm()

  /**
   * Attempt to auto-fetch the Championship ID from FACEIT via our server-side proxy.
   */
  const lookupChampionshipId = async (seasonId: string, stageId?: string, conferenceId?: string) => {
    const version = ++lookup.current
    setChampionshipStatus(<><Search size={12} /> Looking up Championship ID...</>)

    try {
      const params = new URLSearchParams({ seasonId })
      if (stageId) params.set('stageId', stageId)
      if (conferenceId) params.set('conferenceId', conferenceId)

      const response = await fetch(`/api/faceit/lookup-championship?${params}`)
      const data = await response.json()

      if (version !== lookup.current) return false
      if (!response.ok) throw new Error(data.error || 'Could not look up the championship.')
      if (response.ok && data.championshipId && dispatchFields) {
        dispatchFields({
          type: 'UPDATE',
          path: 'championshipId',
          value: data.championshipId,
        })
        if (!stageId && data.stageId) dispatchFields({ type: 'UPDATE', path: 'stageId', value: data.stageId })
        const details = [data.regionName, data.divisionName, data.conferenceName].filter(Boolean).join(' → ')
        setChampionshipStatus(<><CheckCircle size={12} /> Championship ID found and filled in! ({details || 'auto-detected'})</>)
        return true
      }
    } catch (err) {
      if (version !== lookup.current) return false
      setError((err as Error).message)
    }
    setChampionshipStatus('')
    setSuccess('')
    return false
  }

  const handleParse = async () => {
    setError('')
    setSuccess('')
    ++lookup.current
    setChampionshipStatus('')

    if (!url.trim()) {
      setError('Please enter a FaceIt URL')
      return
    }

    const parsed = parseFaceitUrl(url)
    let foundAny = false
    let extractedSeasonId: string | null = null
    let extractedStageId: string | null = null
    let extractedConferenceId: string | null = null
    let alreadyHasChampionship = false

    // Set championship ID if found directly in the URL
    if (parsed.championshipId && isValidFaceitId(parsed.championshipId) && dispatchFields) {
      dispatchFields({
        type: 'UPDATE',
        path: 'championshipId',
        value: parsed.championshipId,
      })
      foundAny = true
      alreadyHasChampionship = true
    }

    // Set league ID if found and valid
    if (parsed.leagueId && isValidFaceitId(parsed.leagueId) && dispatchFields) {
      dispatchFields({
        type: 'UPDATE',
        path: 'leagueId',
        value: parsed.leagueId,
      })
      foundAny = true
    }

    // Set season ID if found and valid
    if (parsed.seasonId && isValidFaceitId(parsed.seasonId) && dispatchFields) {
      dispatchFields({
        type: 'UPDATE',
        path: 'seasonId',
        value: parsed.seasonId,
      })
      foundAny = true
      extractedSeasonId = parsed.seasonId
    }

    // Set stage ID if found and valid
    if (parsed.stageId && isValidFaceitId(parsed.stageId) && dispatchFields) {
      dispatchFields({
        type: 'UPDATE',
        path: 'stageId',
        value: parsed.stageId,
      })
      foundAny = true
      extractedStageId = parsed.stageId
    }

    // Track conference ID for championship lookup (not a form field, just used for API lookup)
    if (parsed.conferenceId && isValidFaceitId(parsed.conferenceId)) {
      extractedConferenceId = parsed.conferenceId
    }

    if (foundAny) {
      setSuccess(<><CheckCircle size={12} /> IDs extracted and filled in! Check the form below.</>)
      setUrl('')

      // If we got a Season ID but no Championship ID from the URL, try to auto-fetch it
      if (extractedSeasonId && !alreadyHasChampionship) {
        dispatchFields?.({ type: 'UPDATE', path: 'championshipId', value: '' })
        if (!extractedStageId) dispatchFields?.({ type: 'UPDATE', path: 'stageId', value: '' })
        await lookupChampionshipId(extractedSeasonId, extractedStageId || undefined, extractedConferenceId || undefined)
      }
    } else {
      setError(<><XCircle size={12} /> Could not extract any valid IDs from this URL. Please check the URL format.</>)
    }
  }

  return (
    <div className="faceit-url-helper">
      <h3 className="faceit-url-helper__title">
        <Link size={12} /> Quick Fill from FaceIt URL
      </h3>
      <p className="faceit-url-helper__description">
        Paste a FACEIT standings or championship link. Include the stage and conference when available.
      </p>

      <div className="faceit-url-helper__input-group">
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleParse() } }}
          placeholder="Paste a FACEIT link"
          className="faceit-url-helper__input"
        />
        <button
          type="button"
          onClick={handleParse}
          className="faceit-url-helper__button"
        >
          Extract IDs
        </button>
      </div>

      {championshipStatus && (
        <div className="faceit-url-helper__message faceit-url-helper__message--info">
          {championshipStatus}
        </div>
      )}

      {error && (
        <div className="faceit-url-helper__message faceit-url-helper__message--error" style={{ whiteSpace: 'pre-line' }}>
          {error}
        </div>
      )}

      {success && (
        <div className="faceit-url-helper__message faceit-url-helper__message--success">
          {success}
        </div>
      )}

      <details className="faceit-url-helper__formats">
        <summary>
          <ClipboardList size={14} /> Supported URL formats
        </summary>
        <ul>
          <li><strong>League Standings:</strong> /league/[NAME]/[LEAGUE-ID]/[SEASON-ID]/standings?stage=...</li>
          <li><strong>Championship:</strong> URLs containing /championships/[ID]</li>
        </ul>
        <p className="faceit-url-helper__formats-tip">
          <Lightbulb size={14} /> Tip: The standings URL is best! It contains league, season, and stage IDs all in one.
          The Championship ID will be auto-detected when possible.
        </p>
      </details>
    </div>
  )
}

export default FaceitUrlHelper

/**
 * Team URL Helper Component
 * 
 * Simplified version that only extracts Team ID for use on the Teams collection
 */
export const TeamUrlHelper: React.FC = () => {
  const [url, setUrl] = useState('')
  const [error, setError] = useState<React.ReactNode>('')
  const [success, setSuccess] = useState<React.ReactNode>('')
  const { dispatchFields } = useForm()

  const handleParse = () => {
    setError('')
    setSuccess('')

    if (!url.trim()) {
      setError('Please enter a FaceIt team URL')
      return
    }

    const parsed = parseFaceitUrl(url)

    // Only extract team ID
    if (parsed.teamId && isValidFaceitId(parsed.teamId) && dispatchFields) {
      dispatchFields({
        type: 'UPDATE',
        path: 'faceitTeamId',
        value: parsed.teamId,
      })
      setSuccess(<><CheckCircle size={12} /> Team ID extracted and filled in!</>)
      setUrl('')
    } else {
      setError(<><XCircle size={12} /> Could not extract team ID from this URL. Please use the team’s FACEIT profile URL.</>)
    }
  }

  return (
    <div className="faceit-url-helper">
      <h3 className="faceit-url-helper__title">
        <Link size={12} /> Quick Fill Team ID from URL
      </h3>
      <p className="faceit-url-helper__description">
        Paste the team’s FACEIT profile URL to automatically extract the Team ID.
      </p>

      <div className="faceit-url-helper__input-group">
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleParse() } }}
          placeholder="https://www.faceit.com/en/teams/bc03efbc-725a-42f2-8acb-c8ee9783c8ae"
          className="faceit-url-helper__input"
        />
        <button
          type="button"
          onClick={handleParse}
          className="faceit-url-helper__button"
        >
          Extract ID
        </button>
      </div>

      {error && (
        <div className="faceit-url-helper__message faceit-url-helper__message--error">
          {error}
        </div>
      )}

      {success && (
        <div className="faceit-url-helper__message faceit-url-helper__message--success">
          {success}
        </div>
      )}

      <p className="faceit-url-helper__example">
        <Lightbulb size={14} /> Example: <code>https://www.faceit.com/en/teams/bc03efbc-725a-42f2-8acb-c8ee9783c8ae</code>
      </p>
    </div>
  )
}

