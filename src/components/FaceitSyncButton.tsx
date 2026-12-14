'use client'

import React from 'react'
import { Button, useFormFields, useDocumentInfo } from '@payloadcms/ui'
import { useFaceitSync } from '@/hooks/useFaceitSync'
import { CheckCircle, Loader2 } from 'lucide-react'

export default function FaceitSyncButton() {
  // Get document ID from the document context (more reliable for saved documents)
  const { id: docId } = useDocumentInfo()
  
  // Get form field values
  const currentFaceitLeague = useFormFields(([fields]) => fields.currentFaceitLeague)
  const faceitTeamId = useFormFields(([fields]) => fields.faceitTeamId)
  const teamIdField = useFormFields(([fields]) => fields.id)
  
  // Use document ID if available, otherwise fall back to form field
  const teamId = docId || teamIdField?.value
  
  // Get league ID from form field (handle both ID and object formats)
  const leagueId = currentFaceitLeague?.value
    ? typeof currentFaceitLeague.value === 'object'
      ? (currentFaceitLeague.value as { id: number }).id
      : currentFaceitLeague.value
    : undefined

  // Use the custom hook for all sync logic
  const {
    syncing,
    message,
    error,
    leagueData,
    lastSynced,
    sync,
  } = useFaceitSync({
    teamId: teamId as number | string | undefined,
    faceitTeamId: faceitTeamId?.value as string | undefined,
    leagueId: leagueId as number | string | undefined,
  })

  return (
    <div className="faceit-sync-button">
      {leagueId && !error && !leagueData && (
        <div className="faceit-sync-button__status faceit-sync-button__status--loading">
          <Loader2 size={14} className="animate-spin faceit-sync-button__inline-icon" /> Loading league configuration...
        </div>
      )}
      
      {leagueData && !message && (
        <div className="faceit-sync-button__status faceit-sync-button__status--ready">
          <CheckCircle size={14} className="faceit-sync-button__inline-icon" /> Ready to sync: {leagueData.name}
        </div>
      )}
      
      {syncing && (
        <div className="faceit-sync-button__status faceit-sync-button__status--syncing">
          {message || 'Syncing with FaceIt API...'}
        </div>
      )}
      
      <Button
        onClick={sync}
        disabled={syncing || !teamId || !leagueData || !faceitTeamId?.value}
        buttonStyle="primary"
      >
        {syncing ? 'Syncing...' : 'Sync from FaceIt Now'}
      </Button>
      
      {lastSynced && !syncing && (
        <div className="faceit-sync-button__last-synced">
          Last synced: {new Date(lastSynced).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true
          })}
        </div>
      )}
      
      {message && !syncing && (
        <div role="status" className={`faceit-sync-button__status faceit-sync-button__status--${error ? 'error' : 'success'}`}>
          {message}
        </div>
      )}
      
      <div className="faceit-sync-button__description">
        <p>Save the team and league first. Sync updates standings, opponents, dates and lobby links.</p>
        <p>When a scheduled match moves, production staff need to sign up again.</p>
      </div>
    </div>
  )
}
