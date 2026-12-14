'use client'

import React, { useState } from 'react'
import { useDocumentInfo, useFormModified, toast } from '@payloadcms/ui'
import { Megaphone, AlertTriangle } from 'lucide-react'
import { postScrimReminderAction } from '@/actions/post-scrim-reminder'

interface ReminderButtonProps {
  dayDate: string
  blockTime?: string
  blockId?: string
  expectedLastUpdated?: string | null
  /** Activity name shown in the button/modal copy, e.g. "Scrim", "Warmup", "VOD Review" */
  activityLabel?: string
  hasOpponent: boolean
  reminderPosted?: boolean
  onReminderPosted: () => void
}

/**
 * Button component for posting scrim reminders to Discord
 * Extracted from ScheduleEditor for better code organization
 */
export const ReminderButton: React.FC<ReminderButtonProps> = ({ 
  dayDate, 
  blockTime,
  blockId,
  expectedLastUpdated,
  activityLabel = 'Scrim',
  hasOpponent, 
  reminderPosted,
  onReminderPosted 
}) => {
  const { id } = useDocumentInfo()
  const isModified = useFormModified()
  const [isPosting, setIsPosting] = useState(false)
  const [showModal, setShowModal] = useState(false)

  if (!id) return null

  const handlePost = async () => {
    if (isModified || isPosting) return
    setShowModal(false)
    setIsPosting(true)
    try {
      const result = await postScrimReminderAction(Number(id), dayDate, blockTime, expectedLastUpdated, blockId)
      if (result.success) {
        toast.success(`${activityLabel} reminder posted!`)
        onReminderPosted()
      } else {
        toast.error(result.error || 'Failed to post reminder')
      }
    } catch (error) {
      toast.error('Error posting reminder')
    } finally {
      setIsPosting(false)
    }
  }

  // Disable if no opponent is set
  if (!hasOpponent) {
    return (
      <button
        type="button"
        className="schedule-editor__reminder-btn schedule-editor__reminder-btn--disabled"
        disabled
        title="Set an opponent first"
      >
        <Megaphone size={12} /> Set opponent to post reminder
      </button>
    )
  }

  return (
    <>
      <button
        type="button"
        className={`schedule-editor__reminder-btn ${reminderPosted ? 'schedule-editor__reminder-btn--posted' : ''}`}
        onClick={() => setShowModal(true)}
        disabled={isPosting}
      >
        {isPosting ? <><Megaphone size={12} /> Posting...</> : reminderPosted ? '✓ Reminder Posted' : <><Megaphone size={12} /> Post Reminder</>}
      </button>

      {showModal && (
        <div className="schedule-editor__modal-overlay" onClick={() => setShowModal(false)}>
          <div className="schedule-editor__modal schedule-editor__modal--reminder" onClick={(e) => e.stopPropagation()}>
            <div className="schedule-editor__modal-header">
              <span className="schedule-editor__modal-icon"><Megaphone size={16} /></span>
              <h3>Post {activityLabel} Reminder</h3>
            </div>
            <div className="schedule-editor__modal-body">
              {isModified && (
                <p className="schedule-editor__modal-warning">
                  <AlertTriangle size={14} /> You have unsaved changes. Save first to ensure the latest info is posted.
                </p>
              )}
              <p>Post a reminder for <strong>{dayDate}{blockTime && ` at ${blockTime}`}</strong> to the <strong>Schedule thread</strong>?</p>
              {reminderPosted && (
                <p className="schedule-editor__modal-hint">A reminder was already posted for this block.</p>
              )}
            </div>
            <div className="schedule-editor__modal-actions">
              <button
                type="button"
                className="schedule-editor__modal-cancel"
                onClick={() => setShowModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="schedule-editor__modal-confirm schedule-editor__modal-confirm--reminder"
                onClick={handlePost}
                disabled={isModified || isPosting}
              >
                {isModified ? 'Save first' : reminderPosted ? 'Post Again' : 'Post Reminder'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
