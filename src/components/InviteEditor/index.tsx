'use client'

import { inputTime, storedTime } from '@/utilities/dateTimeInput'
import Link from 'next/link'
import React, { useState, useEffect, useCallback, useRef } from 'react'
import { PUG_REGIONS } from '@/pug/types'
import { useSearchParams } from 'next/navigation'
import {
  Save, Check, AlertCircle, Loader2, ArrowLeft, Trash2,
  Link as LinkIcon, Copy, Shield, Users, Clock, Mail, User,
  ChevronRight, CheckCircle, XCircle, Gamepad2,
} from 'lucide-react'
import { EDITOR_CSS, styles as editorStyles } from '@/components/PersonEditor'
import { useConfirm } from '@/components/ConfirmDialog'
import { requestDelete } from '@/utilities/requestDelete'
import { EXTRA_FLAGS } from '@/access/titles'

// ── Types ──

type InviteLink = {
  id: number
  token: string
  role: string
  teamAccess?: any[]
  departments?: Record<string, boolean>
  linkedPerson?: any
  email?: string
  expiresAt: string
  usedAt?: string
  usedBy?: any
  createdBy?: any
  createdAt?: string
}

type Team = { id: number; name: string }
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

const ROLES = [
  { value: 'admin', label: 'Admin', icon: '👑', color: '#f59e0b', desc: 'Full system access' },
  { value: 'staff-manager', label: 'Staff Manager', icon: '⚙️', color: '#34d399', desc: 'Manage staff & teams' },
  { value: 'user', label: 'User', icon: '👤', color: '#6b7280', desc: 'Basic department access' },
]

// Icons keyed the same as EXTRA_FLAGS, the source of truth for which flags exist and their labels.
const DEPARTMENT_ICON: Record<string, string> = {
  isProductionStaff: '🎬',
  isSocialMediaStaff: '📱',
  isGraphicsStaff: '🎨',
  isVideoStaff: '🎥',
  isEventsStaff: '🎉',
  isScoutingStaff: '🔍',
  isContentCreator: '📺',
  isPugAdmin: '🎮',
  canUploadExternalScrims: '📤',
}
const DEPARTMENTS = EXTRA_FLAGS.map((f) => ({ key: f.key, label: f.label, icon: DEPARTMENT_ICON[f.key] ?? '•' }))

const PUG_ROLES = [
  { key: 'tank', label: 'Tank' },
  { key: 'flex-dps', label: 'Flex DPS' },
  { key: 'hitscan-dps', label: 'Hitscan DPS' },
  { key: 'flex-support', label: 'Flex Support' },
  { key: 'main-support', label: 'Main Support' },
]

const PUG_REGION_CHIPS = PUG_REGIONS.map((r) => ({ key: r.value, label: r.label }))

const getRoleConfig = (r: string) => ROLES.find(x => x.value === r) ?? ROLES[ROLES.length - 1]

const getInviteStatus = (invite: InviteLink) => {
  if (invite.usedAt) return { label: 'Used', color: '#6b7280', icon: CheckCircle }
  if (new Date(invite.expiresAt) < new Date()) return { label: 'Expired', color: '#ef4444', icon: XCircle }
  return { label: 'Active', color: '#34d399', icon: CheckCircle }
}

// ── Invite Editor ──

export function InviteEditorView() {
  const searchParams = useSearchParams()
  const inviteId = searchParams.get('id')
  const isNew = !inviteId

  const original = useRef<InviteLink | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loading, setLoading] = useState(!isNew)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const confirm = useConfirm()
  const [teams, setTeams] = useState<Team[]>([])
  const [copied, setCopied] = useState(false)

  const [token, setToken] = useState('')
  const [role, setRole] = useState('user')
  const [teamAccess, setTeamAccess] = useState<number[]>([])
  const [departments, setDepartments] = useState<Record<string, boolean>>({})
  const [email, setEmail] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [usedAt, setUsedAt] = useState('')
  const [usedByName, setUsedByName] = useState('')
  const [createdByName, setCreatedByName] = useState('')
  const [pugIsForPug, setPugIsForPug] = useState(false)
  const [pugApprovedRoles, setPugApprovedRoles] = useState<string[]>([])
  const [pugRegion, setPugRegion] = useState('')

  // Set default expiry for new invites
  useEffect(() => {
    if (isNew) {
      const d = new Date()
      d.setDate(d.getDate() + 7)
      setExpiresAt(inputTime(d))
    }
  }, [isNew])

  const fetchTeams = useCallback(async () => {
    try {
      const res = await fetch('/api/teams?limit=100&depth=0')
      if (res.ok) {
        const data = await res.json()
        setTeams((data.docs ?? []).sort((a: Team, b: Team) => a.name.localeCompare(b.name)))
      }
    } catch {}
  }, [])

  const fetchInvite = useCallback(async (signal?: AbortSignal) => {
    if (!inviteId) { setLoading(false); return }
    setLoading(true)
    setLoadFailed(false)
    try {
      const res = await fetch(`/api/invite-links/${inviteId}?depth=1`, { signal })
      if (!res.ok) throw new Error('Load failed')
      const inv = await res.json()
      if (signal?.aborted) return
      original.current = inv
      setToken(inv.token ?? '')
      setRole(inv.role ?? 'user')
      setTeamAccess((inv.teamAccess ?? []).map((t: any) => typeof t === 'object' ? t.id : t))
      setDepartments(inv.departments ?? {})
      setEmail(inv.email ?? '')
      setExpiresAt(inputTime(inv.expiresAt))
      setUsedAt(inv.usedAt ?? '')
      setUsedByName(typeof inv.usedBy === 'object' ? (inv.usedBy?.name || inv.usedBy?.email) : '')
      setCreatedByName(typeof inv.createdBy === 'object' ? (inv.createdBy?.name || inv.createdBy?.email) : '')
      setPugIsForPug(inv.pugInvite?.isForPug ?? false)
      setPugApprovedRoles(inv.pugInvite?.approvedRoles ?? [])
      setPugRegion(inv.pugInvite?.region ?? '')
    } catch {
      if (!signal?.aborted) setLoadFailed(true)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [inviteId])

  useEffect(() => { void fetchTeams() }, [fetchTeams])
  useEffect(() => {
    const controller = new AbortController()
    void fetchInvite(controller.signal)
    return () => controller.abort()
  }, [fetchInvite])

  const showTeams = ['staff-manager'].includes(role)

  const handleSave = async () => {
    setSaveStatus('saving')
    setErrorMsg('')
    try {
      const expiration = storedTime(expiresAt, original.current?.expiresAt)
      if (!expiration) throw new Error('Choose an expiration date and time.')
      if (pugIsForPug && !pugRegion) throw new Error('Choose a region for the PUG invite.')
      const payload: Record<string, any> = {
        role,
        email: email || null,
        expiresAt: expiration,
        departments,
      }
      if (showTeams) payload.teamAccess = teamAccess
      payload.pugInvite = {
        isForPug: pugIsForPug,
        approvedRoles: pugIsForPug ? pugApprovedRoles : [],
        region: pugIsForPug ? pugRegion : null,
      }

      const url = inviteId ? `/api/invite-links/${inviteId}` : '/api/invite-links'
      const method = inviteId ? 'PATCH' : 'POST'
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })

      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.errors?.[0]?.message ?? 'Failed to save')
      }

      const doc = await res.json()
      original.current = doc.doc ?? doc
      setSaveStatus('saved')
      if (isNew) {
        const newId = doc.doc?.id ?? doc.id
        setTimeout(() => { window.location.href = `/admin/edit-invite?id=${newId}` }, 500)
      } else {
        setTimeout(() => setSaveStatus('idle'), 2500)
      }
    } catch (err: any) {
      setSaveStatus('error')
      setErrorMsg(err.message ?? 'Failed to save')
    }
  }

  const handleDelete = async () => {
    if (!inviteId) return
    const confirmed = await confirm({
      title: 'Delete Invite Link',
      message: 'Delete this invite link?',
      confirmLabel: 'Delete',
      variant: 'danger',
    })
    if (!confirmed) return
    const deleteError = await requestDelete(`/api/invite-links/${inviteId}`)
    if (deleteError) {
      setSaveStatus('error')
      setErrorMsg(deleteError)
      return
    }
    window.location.href = '/admin/collections/invite-links'
  }

  const copyLink = async () => {
    const link = `${window.location.origin}/invite/${token}`
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      const field = document.getElementById('invite-link') as HTMLInputElement | null
      field?.select()
      setSaveStatus('error')
      setErrorMsg('Clipboard unavailable. Copy the selected invite link manually.')
    }
  }

  const toggleTeam = (id: number) => {
    setTeamAccess(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id])
  }

  const toggleDept = (key: string) => {
    setDepartments(prev => ({ ...prev, [key]: !prev[key] }))
  }

  const roleConf = getRoleConfig(role)
  const status = inviteId ? getInviteStatus({ expiresAt, usedAt } as any) : null
  const isUsed = Boolean(usedAt)

  if (loadFailed) {
    return <div style={editorStyles.container} role="alert">Could not load this invite. <button onClick={() => void fetchInvite()}>Retry</button></div>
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
        .role-option { text-align: left; background: transparent; font: inherit; display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 8px; cursor: pointer; transition: all 0.15s; border: 2px solid transparent; }
        .role-option:hover { background: rgba(255,255,255,0.03); }
        .role-option.selected { border-color: currentColor; background: rgba(255,255,255,0.02); }
        .role-option.disabled { opacity: 0.35; cursor: not-allowed; }
        .dept-chip { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px; font-size: 13px; cursor: pointer; transition: all 0.15s; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); }
        .dept-chip:hover { background: rgba(255,255,255,0.06); }
        .dept-chip.on { background: rgba(52, 211, 153, 0.08); border-color: rgba(52, 211, 153, 0.3); color: #34d399; }
        .team-chip { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; transition: all 0.15s; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); }
        .team-chip:hover { background: rgba(255,255,255,0.06); }
        .team-chip.selected { background: rgba(139, 92, 246, 0.08); border-color: rgba(139, 92, 246, 0.3); color: #a78bfa; }
      `}</style>

      <Link href="/admin/collections/invite-links" className="back-link"><ArrowLeft size={14} /> Back to Invites</Link>

      {/* Header */}
      <div style={editorStyles.header}>
        <div className="record-heading" style={editorStyles.headerLeft}>
          <div style={{ width: 50, height: 50, borderRadius: 12, background: `${roleConf.color}15`, border: `2px solid ${roleConf.color}30`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}>
            {roleConf.icon}
          </div>
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: '#e2e8f0', margin: 0 }}>
              {isNew ? 'New Invite Link' : `${roleConf.label} Invite`}
            </h1>
            {token && <span style={{ fontFamily: "'SF Mono','Fira Code',monospace", fontSize: 12, color: 'var(--elmt-text-disabled)' }}>{token}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {status && <span style={{ fontSize: 12, fontWeight: 500, color: status.color, padding: '4px 10px', borderRadius: 12, background: `${status.color}15` }}>{status.label}</span>}
          {inviteId && <button className="remove-btn" style={{ width: 'auto', padding: '8px 14px', fontSize: 13 }} aria-label="Delete invite" disabled={saveStatus === 'saving'} onClick={handleDelete}><Trash2 size={14} /></button>}
          {!isUsed && (
            <button className="profile-save-btn" onClick={handleSave} disabled={saveStatus === 'saving' || (isNew && saveStatus === 'saved')}>
              {saveStatus === 'saving' ? <><Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> Saving...</>
                : saveStatus === 'saved' ? <><Check size={16} /> Saved!</>
                : saveStatus === 'error' ? <><AlertCircle size={16} /> Error</>
                : <><Save size={16} /> {isNew ? 'Create Invite' : 'Save Changes'}</>}
            </button>
          )}
        </div>
      </div>
      {saveStatus === 'error' && errorMsg && <p role="alert" style={{ color: '#f87171', fontSize: 12, marginBottom: 12 }}>{errorMsg}</p>}

      {/* Copy Link Bar */}
      {token && !isNew && (
        <div className="profile-card" style={{ ...editorStyles.card, padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
            <LinkIcon size={16} style={{ color: '#34d399', flexShrink: 0 }} />
            <input id="invite-link" aria-label="Invite link" readOnly value={`${window.location.origin}/invite/${token}`}
              onFocus={e => e.target.select()} style={{ minWidth: 0, width: '100%', fontFamily: 'monospace' }} />
          </div>
          <button className="profile-save-btn" style={{ padding: '6px 14px', fontSize: 12, flexShrink: 0 }} onClick={copyLink}>
            {copied ? <><Check size={14} /> Copied!</> : <><Copy size={14} /> Copy Link</>}
          </button>
        </div>
      )}

      <div className="record-grid" style={editorStyles.grid}>
        <div style={editorStyles.leftColumn}>
          {/* Role Selector */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Shield size={16} /> Role</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {ROLES.map(r => (
                <button type="button" disabled={isUsed} aria-pressed={role === r.value}
                  key={r.value}
                  className={`role-option ${role === r.value ? 'selected' : ''} ${isUsed ? 'disabled' : ''}`}
                  style={{ color: r.color }}
                  onClick={() => !isUsed && setRole(r.value)}
                >
                  <span style={{ fontSize: 18 }}>{r.icon}</span>
                  <div>
                    <span style={{ fontWeight: role === r.value ? 600 : 400 }}>{r.label}</span>
                    <p style={{ fontSize: 12, color: 'var(--elmt-text-disabled)', margin: '1px 0 0' }}>{r.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Department Access */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Users size={16} /> Department Access</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {DEPARTMENTS.map(d => (
                <button
                  key={d.key}
                  aria-pressed={!!(departments[d.key])} className={`dept-chip ${departments[d.key] ? 'on' : ''}`}
                  onClick={() => !isUsed && toggleDept(d.key)}
                  disabled={isUsed}
                >
                  {d.icon} {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div style={editorStyles.rightColumn}>
          {/* Email */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Mail size={16} /> Pre-assigned Email</h3>
            <input
              className="profile-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Optional: email@example.com"
              readOnly={isUsed}
            />
            <p style={{ fontSize: 12, color: 'var(--elmt-text-disabled)', marginTop: 4 }}>User must sign up with this email address</p>
          </div>

          {/* Expiry */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Clock size={16} /> Expiration</h3>
            <p style={editorStyles.fieldHint}>Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
            <input
              className="profile-input"
              type="datetime-local" aria-label="Expiration" required
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              readOnly={isUsed}
            />
          </div>

          {/* Assigned Teams */}
          {showTeams && (
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><Users size={16} /> Assigned Teams</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {teams.map(t => (
                  <button
                    key={t.id}
                    aria-pressed={!!(teamAccess.includes(t.id))} className={`team-chip ${teamAccess.includes(t.id) ? 'selected' : ''}`}
                    onClick={() => !isUsed && toggleTeam(t.id)}
                    disabled={isUsed}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* PUG Invite Settings */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Gamepad2 size={16} /> PUG Invite Settings</h3>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: isUsed ? 'not-allowed' : 'pointer', marginBottom: pugIsForPug ? 14 : 0 }}>
              <input
                type="checkbox"
                checked={pugIsForPug}
                onChange={(e) => !isUsed && setPugIsForPug(e.target.checked)}
                disabled={isUsed}
                style={{ accentColor: '#8b5cf6', width: 16, height: 16 }}
              />
              <span style={{ fontSize: 13, color: pugIsForPug ? '#a78bfa' : 'rgba(255,255,255,0.5)' }}>
                Grant PUG invite-tier access
              </span>
            </label>
            {pugIsForPug && (
              <>
                <div style={{ marginBottom: 12 }}>
                  <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 6 }}>Region</p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {PUG_REGION_CHIPS.map((r) => (
                      <button
                        key={r.key}
                        aria-pressed={!!(pugRegion === r.key)} className={`team-chip ${pugRegion === r.key ? 'selected' : ''}`}
                        onClick={() => !isUsed && setPugRegion(r.key)}
                        disabled={isUsed}
                      >
                        {pugRegion === r.key && <Check size={12} />}
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 6 }}>Approved Roles</p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {PUG_ROLES.map((r) => (
                      <button
                        key={r.key}
                        aria-pressed={!!(pugApprovedRoles.includes(r.key))} className={`team-chip ${pugApprovedRoles.includes(r.key) ? 'selected' : ''}`}
                        onClick={() => !isUsed && setPugApprovedRoles(prev =>
                          prev.includes(r.key) ? prev.filter(x => x !== r.key) : [...prev, r.key]
                        )}
                        disabled={isUsed}
                      >
                        {pugApprovedRoles.includes(r.key) && <Check size={12} />}
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Used Info */}
          {isUsed && (
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><CheckCircle size={16} /> Used</h3>
              {usedByName && (
                <div style={editorStyles.editableField}>
                  <label style={editorStyles.fieldLabel}>Used By</label>
                  <p style={{ fontSize: 14, color: '#e2e8f0', margin: 0 }}>{usedByName}</p>
                </div>
              )}
              <div style={editorStyles.editableField}>
                <label style={editorStyles.fieldLabel}>Used At</label>
                <p style={{ fontSize: 14, color: '#e2e8f0', margin: 0 }}>{new Date(usedAt).toLocaleString()}</p>
              </div>
            </div>
          )}

          {/* Created By */}
          {createdByName && (
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><User size={16} /> Created By</h3>
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', margin: 0 }}>{createdByName}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
