'use client'

import { inputTime, storedTime } from '@/utilities/dateTimeInput'
import Link from 'next/link'
import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  Save, Check, AlertCircle, Loader2, ArrowLeft, Trash2,
  Link as LinkIcon, Globe, Trophy, Clock,
  MessageSquare,
} from 'lucide-react'
import { EDITOR_CSS, styles as editorStyles } from '@/components/PersonEditor'
import { useConfirm } from '@/components/ConfirmDialog'
import { requestDelete } from '@/utilities/requestDelete'

// ── Types ──

type CalendarEvent = {
  id: number
  title: string
  eventType: string
  internalEventType?: string
  region?: string
  dateStart: string
  dateEnd?: string
  description?: string
  links?: Array<{ label: string; url: string; id?: string }>
  publishToDiscord?: boolean
  createdAt?: string
  updatedAt?: string
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

const EVENT_TYPES = [
  { value: 'faceit', label: 'FACEIT', icon: '🏆', color: '#f97316' },
  { value: 'owcs', label: 'OWCS', icon: '⚔️', color: '#ef4444' },
  { value: 'community', label: 'Community', icon: '🎉', color: '#8b5cf6' },
  { value: 'internal', label: 'Internal', icon: '🏠', color: '#06b6d4' },
]

const INTERNAL_TYPES = [
  { value: 'seminar', label: 'Seminar', icon: '🎓' },
  { value: 'pugs', label: 'Pugs', icon: '🎮' },
  { value: 'internal-tournament', label: 'Internal Tournament', icon: '🏅' },
  { value: 'other', label: 'Other', icon: '📋' },
]

const REGIONS = [
  { value: 'NA', label: 'NA' }, { value: 'EU', label: 'EU' }, { value: 'EMEA', label: 'EMEA' },
  { value: 'SA', label: 'SA' }, { value: 'OCE', label: 'OCE' }, { value: 'SEA', label: 'SEA' },
  { value: 'APAC', label: 'APAC' }, { value: 'China', label: 'China' }, { value: 'global', label: 'Global' },
]

const getEventTypeConfig = (type: string) => EVENT_TYPES.find(t => t.value === type) ?? EVENT_TYPES[0]

// ── Event Editor ──

export function CalendarEventEditorView({ canEdit = true }: { canEdit?: boolean }) {
  const searchParams = useSearchParams()
  const eventId = searchParams.get('id')
  const isNew = !eventId
  const confirm = useConfirm()

  const original = useRef<CalendarEvent | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loading, setLoading] = useState(!isNew)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [errorMsg, setErrorMsg] = useState('')

  const [title, setTitle] = useState('')
  const [eventType, setEventType] = useState('community')
  const [internalEventType, setInternalEventType] = useState('other')
  const [region, setRegion] = useState('')
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')
  const [description, setDescription] = useState('')
  const [links, setLinks] = useState<Array<{ label: string; url: string }>>([])
  const [publishToDiscord, setPublishToDiscord] = useState(true)

  const fetchEvent = useCallback(async (signal?: AbortSignal) => {
    if (!eventId) { setLoading(false); return }
    setLoading(true)
    setLoadFailed(false)
    try {
      const res = await fetch(`/api/global-calendar-events/${eventId}?depth=0`, { signal })
      if (!res.ok) throw new Error('Load failed')
      const ev = await res.json()
      if (signal?.aborted) return
      original.current = ev
      setTitle(ev.title ?? '')
      setEventType(ev.eventType ?? 'community')
      setInternalEventType(ev.internalEventType ?? 'other')
      setRegion(ev.region ?? '')
      setDateStart(inputTime(ev.dateStart))
      setDateEnd(inputTime(ev.dateEnd))
      setDescription(ev.description ?? '')
      setLinks(ev.links ?? [])
      setPublishToDiscord(ev.publishToDiscord ?? true)
    } catch {
      if (!signal?.aborted) setLoadFailed(true)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [eventId])

  useEffect(() => {
    const controller = new AbortController()
    void fetchEvent(controller.signal)
    return () => controller.abort()
  }, [fetchEvent])

  const handleSave = async () => {
    if (!title.trim()) {
      setErrorMsg('Title is required')
      setSaveStatus('error')
      return
    }
    setSaveStatus('saving')
    setErrorMsg('')

    try {
      const start = storedTime(dateStart, original.current?.dateStart)
      const end = storedTime(dateEnd, original.current?.dateEnd)
      if (!start) throw new Error('Choose a start date and time.')
      if (end && Date.parse(end) < Date.parse(start)) throw new Error('End must be at or after the start.')
      if (links.some(l => !!l.url.trim() !== !!l.label.trim())) throw new Error('Enter both a label and a URL for each link, or remove the incomplete link.')
      const payload = {
        title: title.trim(),
        eventType,
        region: region || null,
        dateStart: start,
        dateEnd: end,
        description: description || null,
        links: links.filter(l => l.label.trim() && l.url.trim()),
        publishToDiscord,
        internalEventType: eventType === 'internal' ? internalEventType : null,
      }

      const url = eventId ? `/api/global-calendar-events/${eventId}` : '/api/global-calendar-events'
      const method = eventId ? 'PATCH' : 'POST'
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })

      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.errors?.[0]?.message ?? 'Failed to save')
      }

      const doc = await res.json()
      original.current = doc.doc ?? doc
      setSaveStatus('saved')
      if (isNew) {
        setTimeout(() => { window.location.href = `/admin/edit-event?id=${doc.doc?.id ?? doc.id}` }, 500)
      } else {
        setTimeout(() => setSaveStatus('idle'), 2500)
      }
    } catch (err: any) {
      setSaveStatus('error')
      setErrorMsg(err.message ?? 'Failed to save')
    }
  }

  const handleDelete = async () => {
    if (!eventId || !await confirm({ message: 'Delete this event?', variant: 'danger' })) return
    const deleteError = await requestDelete(`/api/global-calendar-events/${eventId}`)
    if (deleteError) {
      setSaveStatus('error')
      setErrorMsg(deleteError)
      return
    }
    window.location.href = '/admin/calendar-events'
  }

  const addLink = () => setLinks(prev => [...prev, { label: '', url: '' }])
  const removeLink = (i: number) => setLinks(prev => prev.filter((_, idx) => idx !== i))
  const updateLink = (i: number, field: 'label' | 'url', value: string) => {
    setLinks(prev => prev.map((l, idx) => idx === i ? { ...l, [field]: value } : l))
  }

  const conf = getEventTypeConfig(eventType)

  if (loadFailed) {
    return <div style={editorStyles.container} role="alert">Could not load this event. <button onClick={() => void fetchEvent()}>Retry</button></div>
  }
  if (loading) {
    return (
      <div className="record-editor" style={editorStyles.container}>
        <style>{EDITOR_CSS}</style>
        <div style={editorStyles.emptyState}><Loader2 size={32} style={{ animation: 'spin 1s linear infinite' }} /></div>
      </div>
    )
  }

  return (
    <div className="record-editor" style={editorStyles.container}>
      <style>{EDITOR_CSS + `
        .type-option { background: transparent; font: inherit; text-align: left; width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 8px; cursor: pointer; transition: all 0.15s; border: 2px solid transparent; }
        .type-option:hover { background: rgba(255,255,255,0.03); }
        .type-option.selected { border-color: currentColor; background: rgba(255,255,255,0.02); }
        .region-chip { display: inline-flex; padding: 6px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; transition: all 0.15s; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); }
        .region-chip:hover { background: rgba(255,255,255,0.06); }
        .region-chip.selected { background: rgba(52, 211, 153, 0.08); border-color: rgba(52, 211, 153, 0.3); color: #34d399; }
      `}</style>

      <Link href={canEdit ? '/admin/calendar-events' : '/admin/calendar'} className="back-link">
        <ArrowLeft size={14} /> {canEdit ? 'Calendar events' : 'Calendar'}
      </Link>
      {!canEdit && <p>View only. Events staff can edit this event.</p>}
      <fieldset disabled={!canEdit} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        {/* Header */}
        <div style={editorStyles.header}>
          <div className="record-heading" style={editorStyles.headerLeft}>
            <div style={{ width: 50, height: 50, borderRadius: 12, background: `${conf.color}15`, border: `2px solid ${conf.color}30`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}>
              {conf.icon}
            </div>
            <div>
              <input className="profile-input" style={{ ...editorStyles.nameInput, fontSize: 22 }} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Event title" placeholder="Event title..." />
            </div>
          </div>
          {canEdit && <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {eventId && <button className="remove-btn" style={{ width: 'auto', padding: '8px 14px', fontSize: 13 }} aria-label="Delete event" disabled={saveStatus === 'saving'} onClick={handleDelete}><Trash2 size={14} /></button>}
            <button className="profile-save-btn" onClick={handleSave} disabled={saveStatus === 'saving' || (isNew && saveStatus === 'saved')}>
              {saveStatus === 'saving' ? <><Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> Saving...</>
                : saveStatus === 'saved' ? <><Check size={16} /> Saved!</>
                : saveStatus === 'error' ? <><AlertCircle size={16} /> Error</>
                : <><Save size={16} /> {isNew ? 'Create Event' : 'Save Changes'}</>}
            </button>
          </div>}
        </div>
        {saveStatus === 'error' && errorMsg && <p role="alert" style={{ color: '#f87171', fontSize: 12, marginBottom: 12 }}>{errorMsg}</p>}

        <div className="record-grid" style={editorStyles.grid}>
          <div style={editorStyles.leftColumn}>
            {/* Date & Time */}
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><Clock size={16} /> Date & Time</h3>
              <div style={editorStyles.editableField}>
                <p style={editorStyles.fieldHint}>Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
                <label htmlFor="event-start" style={editorStyles.fieldLabel}>Start (required)</label>
                <input className="profile-input" id="event-start" type="datetime-local" required value={dateStart} onChange={(e) => setDateStart(e.target.value)} />
              </div>
              <div style={editorStyles.editableField}>
                <label htmlFor="event-end" style={editorStyles.fieldLabel}>End (optional)</label>
                <input className="profile-input" id="event-end" type="datetime-local" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} />
              </div>
            </div>

            {/* Event Type */}
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><Trophy size={16} /> Event Type</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {EVENT_TYPES.map(t => (
                  <button type="button" aria-pressed={eventType === t.value} key={t.value} className={`type-option ${eventType === t.value ? 'selected' : ''}`} style={{ color: t.color }} onClick={() => setEventType(t.value)}>
                    <span style={{ fontSize: 18 }}>{t.icon}</span>
                    <span style={{ fontWeight: eventType === t.value ? 600 : 400 }}>{t.label}</span>
                  </button>
                ))}
              </div>
              {eventType === 'internal' && (
                <div style={{ marginTop: 12, borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 12 }}>
                  <p style={{ fontSize: 12, color: 'var(--elmt-text-disabled)', marginBottom: 8 }}>Internal Event Type</p>
                  {INTERNAL_TYPES.map(t => (
                    <button type="button" aria-pressed={internalEventType === t.value} key={t.value} className={`type-option ${internalEventType === t.value ? 'selected' : ''}`} style={{ color: '#06b6d4', padding: '6px 10px' }} onClick={() => setInternalEventType(t.value)}>
                      <span>{t.icon}</span><span>{t.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

          </div>

          <div style={editorStyles.rightColumn}>
            {/* Region */}
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><Globe size={16} /> Region</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button aria-pressed={!region} className={`region-chip ${!region ? 'selected' : ''}`} onClick={() => setRegion('')}>Any</button>
                {REGIONS.map(r => (
                  <button aria-pressed={region === r.value} key={r.value} className={`region-chip ${region === r.value ? 'selected' : ''}`} onClick={() => setRegion(region === r.value ? '' : r.value)}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Description */}
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><MessageSquare size={16} /> Description</h3>
              <textarea className="profile-input profile-textarea" value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Description" placeholder="Event details..." style={{ minHeight: 100 }} />
            </div>

            {/* Links */}
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><LinkIcon size={16} /> Links</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {links.map((link, i) => (
                  <div className="custom-link-row" key={i}>
                    <input className="profile-input" aria-label={`Link ${i + 1} label`} value={link.label} onChange={(e) => updateLink(i, 'label', e.target.value)} placeholder="Label" />
                    <input className="profile-input" aria-label={`Link ${i + 1} URL`} value={link.url} onChange={(e) => updateLink(i, 'url', e.target.value)} placeholder="https://..." />
                    <button className="remove-btn" aria-label={`Remove link ${i+1}`} onClick={() => removeLink(i)}>✕</button>
                  </div>
                ))}
                <button className="add-link-btn" onClick={addLink}>+ Add Link</button>
              </div>
            </div>
            {/* Discord */}
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><MessageSquare size={16} /> Discord</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)' }}>Publish to Discord Calendar</span>
                  <p style={{ fontSize: 12, color: 'var(--elmt-text-disabled)', margin: '2px 0 0' }}>Show this event in the Discord calendar channel</p>
                </div>
                <button role="switch" aria-label="Publish to Discord calendar" aria-checked={publishToDiscord} className={`toggle-switch ${publishToDiscord ? 'on' : 'off'}`} onClick={() => setPublishToDiscord(!publishToDiscord)} type="button" />
              </div>
            </div>
          </div>
        </div>
      </fieldset>
    </div>
  )
}
