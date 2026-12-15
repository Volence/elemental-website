'use client'

import Link from 'next/link'
import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  Save, Loader2, ArrowLeft, Trash2,
  Shield, Users, Gamepad2, Trophy, Palette, Calendar,
  Globe, Star, Eye, ExternalLink, Hash, Clock,
  ChevronUp, ChevronDown, X,
} from 'lucide-react'
import { EDITOR_CSS, styles as editorStyles } from '@/components/PersonEditor'
import { useConfirm } from '@/components/ConfirmDialog'
import { requestDelete } from '@/utilities/requestDelete'
import { SCHEDULE_TIMEZONES } from '@/utilities/scheduleTimezones'
import { RELEASE_DAY_OPTIONS } from '@/utilities/scheduleReleaseDay'
import { duplicateMembership, teamField } from '@/utilities/teamEditor'
import DiscordMemberPicker from '@/components/DiscordMemberPicker'

// ── Types ──

type Person = { id: number; name: string }
type Team = {
  id: number
  name: string
  slug: string
  region: string
  rating: string
  bio: string
  active: boolean
  brandingPrimary: string
  brandingSecondary: string
  competitiveRating: number | null
  logo: any
  logoFilename: string
  manager: Array<{ person: Person | number; id?: string }>
  coaches: Array<{ person: Person | number; id?: string }>
  captain: Array<{ person: Person | number; id?: string }>
  coCaptain: Person | number | null
  roster: Array<{ person: Person | number; role: string; id?: string }>
  subs: Array<{ person: Person | number; id?: string }>
  achievements: Array<{ achievement: string; id?: string }>
  faceitEnabled: boolean
  faceitTeamId: string
  currentFaceitLeague: any
  faceitShowCompetitiveSection: boolean
  rolePreset: string
  customRoles: string
  scheduleTimezone: string
  nextWeekReleaseDay: string
  scheduleBlocks: Array<{ label: string; startTime: string; endTime: string; id?: string }>
  discordThreads: {
    availabilityThreadId?: string
    calendarThreadId?: string
    scheduleThreadId?: string
    scrimCodesThreadId?: string
  }
  activeTournaments: any[]
  discordCardMessageId: string
  discordEmoji?: string | null
}

const REGIONS = [
  { value: 'NA', label: 'North America' },
  { value: 'EMEA', label: 'EMEA' },
  { value: 'SA', label: 'South America' },
  { value: 'OCE', label: 'Oceania' },
  { value: 'SEA', label: 'Southeast Asia' },
  { value: 'APAC', label: 'Asia-Pacific' },
  { value: 'China', label: 'China' },
  { value: 'Other', label: 'Other' },
]

const ROLES = [
  { value: 'tank', label: 'Tank' },
  { value: 'dps', label: 'DPS' },
  { value: 'support', label: 'Support' },
]

const getPersonName = (p: Person | number | null | undefined): string => {
  if (!p) return ''
  if (typeof p === 'object') return p.name ?? ''
  return `Person #${p}`
}

const relationshipId = (p: Person | number | null | undefined): number | null => {
  if (!p) return null
  if (typeof p === 'object') return p.id
  return p
}

// ── Logo Search ──

function LogoSearch({ value, currentUrl, currentFilename, onChange }: { value: number | null; currentUrl: string; currentFilename: string; onChange: (id: number | null, url: string, filename: string) => void }) {
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<Array<{ id: number; filename: string; url: string; thumbnailURL?: string }>>([])
  const [showDropdown, setShowDropdown] = useState(false)

  const doSearch = useCallback(async (q: string) => {
    if (q.length < 2) { setResults([]); return }
    try {
      const res = await fetch(`/api/graphics-assets?where[filename][contains]=${encodeURIComponent(q)}&where[mimeType][contains]=image&limit=15&depth=0&sort=filename`)
      if (res.ok) {
        const data = await res.json()
        setResults((data.docs ?? []).map((d: any) => ({ id: d.id, filename: d.filename, url: d.url, thumbnailURL: d.thumbnailURL ?? d.url })))
      }
    } catch {}
  }, [])

  useEffect(() => {
    const t = setTimeout(() => doSearch(search), 250)
    return () => clearTimeout(t)
  }, [search, doSearch])

  if (value) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {currentUrl && <img loading="lazy" decoding="async" src={currentUrl} alt="" style={{ width: 32, height: 32, objectFit: 'contain', borderRadius: 4, background: 'rgba(255,255,255,0.05)' }} />}
        <span style={{ fontSize: 13, color: '#e2e8f0', flex: 1 }}>{currentFilename || `Asset #${value}`}</span>
        <button
          type="button"
          onClick={() => onChange(null, '', '')}
          style={{ background: 'none', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4, padding: '3px 6px', cursor: 'pointer', color: 'var(--elmt-text-disabled)', display: 'flex', alignItems: 'center' }}
          title="Remove logo"
        >
          <X size={12} />
        </button>
      </div>
    )
  }

  return (
    <div style={{ position: 'relative' }}>
      <input
        className="profile-input"
        style={{ fontSize: 13, padding: '6px 10px' }}
        value={search}
        onChange={e => { setSearch(e.target.value); setShowDropdown(true) }}
        onFocus={() => setShowDropdown(true)}
        onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
        placeholder="Search files by name..."
      />
      {showDropdown && results.length > 0 && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#1e293b', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, maxHeight: 260, overflowY: 'auto', zIndex: 50 }}>
          {results.map(asset => (
            <div
              key={asset.id}
              style={{ padding: '6px 12px', fontSize: 13, color: '#e2e8f0', cursor: 'pointer', borderBottom: '1px solid rgba(255,255,255,0.04)', transition: 'background 0.1s', display: 'flex', alignItems: 'center', gap: 10 }}
              onMouseDown={e => { e.preventDefault(); onChange(asset.id, asset.url, asset.filename); setSearch(''); setShowDropdown(false) }}
              onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            >
              <img loading="lazy" decoding="async" src={asset.thumbnailURL || asset.url} alt="" style={{ width: 28, height: 28, objectFit: 'contain', borderRadius: 3, background: 'rgba(255,255,255,0.05)', flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{asset.filename}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Team Editor ──

type Member = { id?: string; personId: number | null; personName: string; role?: string }
const member = (row: { id?: string; person: Team['coCaptain']; role?: string }): Member => ({
  id: row.id, personId: relationshipId(row.person), personName: getPersonName(row.person), role: row.role,
})
const membership = (row: Member) => ({ id: row.id, person: row.personId })
const initialBlocks = [
  { label: '6-8 PM', startTime: '18:00', endTime: '20:00' },
  { label: '8-10 PM', startTime: '20:00', endTime: '22:00' },
  { label: '10-12 AM', startTime: '22:00', endTime: '00:00' },
]

function MemberList({ rows, setRows, label, other, setOther, active = false }: {
  rows: Member[]; setRows: React.Dispatch<React.SetStateAction<Member[]>>; label: string
  other?: Member[]; setOther?: React.Dispatch<React.SetStateAction<Member[]>>; active?: boolean
}) {
  const [adding, setAdding] = useState(false)
  const reorder = (index: number, offset: number) => {
    const next = [...rows]
    const [entry] = next.splice(index, 1)
    next.splice(index + offset, 0, entry)
    setRows(next)
  }
  return <>
    {rows.map((row, i) => {
      const name = row.personName || 'Missing person'
      const remove = () => setRows(rows.filter((_, j) => i !== j))
      const moveLabel = active ? 'substitutes' : 'active players'
      return (
        <div className={'person-row member-row' + (setOther ? ' player-row' : '')} key={row.id ?? row.personId}>
          <span className="member-name">{name}</span>
          {active && (
            <select className="role-select" aria-label={`Role for ${name}`} value={row.role ?? ''}
              onChange={e => setRows(rows.map((r, j) => i === j ? { ...r, role: e.target.value } : r))}>
              <option value="" disabled>Role…</option>
              {ROLES.map(role => <option key={role.value} value={role.value}>{role.label}</option>)}
            </select>
          )}
          {setOther && <button className="member-move" aria-label={`Move ${name} to ${moveLabel}`} onClick={() => {
            remove()
            // Array IDs belong to a specific list. Preserve the role if moved back before saving.
            setOther(previous => [...previous, { ...row, id: undefined }])
          }}>{active ? 'To subs' : 'To active'}</button>}
          {rows.length > 1 && (
            <div className="reorder-btns">
              <button className="reorder-btn" onClick={() => reorder(i, -1)} disabled={i === 0} aria-label={`Move ${name} up`} title="Move up"><ChevronUp size={15} /></button>
              <button className="reorder-btn" onClick={() => reorder(i, 1)} disabled={i === rows.length - 1} aria-label={`Move ${name} down`} title="Move down"><ChevronDown size={15} /></button>
            </div>
          )}
          <button className="remove-btn" onClick={remove} aria-label={`Remove ${name} from ${label.toLowerCase()} list`} title={`Remove ${name}`}><Trash2 size={14} /></button>
        </div>
      )
    })}
    {adding ? <div className="person-row">
      <div style={{ flex: 1 }}>
        <DiscordMemberPicker value={null} autoFocus placeholder={`Find ${label.toLowerCase()} by name or Discord ID`}
          excludedIds={[...rows, ...(other ?? [])].map(r => r.personId)}
          onChange={(personId, personName) => {
            if (personId) setRows(previous => [...previous, { personId, personName }])
            setAdding(false)
          }} />
      </div>
      <button className="remove-btn" aria-label={`Cancel adding ${label.toLowerCase()}`} onClick={() => setAdding(false)}><X size={14} /></button>
    </div> : <button className="add-link-btn" onClick={() => setAdding(true)}>+ Add {label}</button>}
  </>
}

export default function TeamEditor({ canDelete = false }: { canDelete?: boolean }) {
  const teamId = useSearchParams().get('id')
  return <TeamLoader key={teamId ?? 'new'} teamId={teamId} canDelete={canDelete} />
}

// Keep the saved row IDs, current names and logo without loading every person's full profile.
const teamEditorUrl = (id: string) => `/api/teams/${id}?depth=1&populate[people][name]=true`

type League = { id: number; name: string }

function TeamLoader({ teamId, canDelete }: { teamId: string | null; canDelete: boolean }) {
  const [team, setTeam] = useState<Team | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [revision, setRevision] = useState(0)
  const [faceitLeagues, setFaceitLeagues] = useState<League[]>([])
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/faceit-leagues?where[isActive][equals]=true&limit=50&depth=0&sort=name&select[name]=true', { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.docs) setFaceitLeagues(data.docs) })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!teamId) return
    const controller = new AbortController()
    setLoadFailed(false)
    fetch(teamEditorUrl(teamId), { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error('Failed to load team')
        const doc = await res.json()
        if (!controller.signal.aborted) setTeam(doc)
      })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true) })
    return () => controller.abort()
  }, [teamId, retry])

  if (loadFailed) return <div role="alert">Could not load this team. <button onClick={() => setRetry(n => n + 1)}>Retry</button></div>
  if (teamId && !team) return <div style={editorStyles.emptyState}><Loader2 size={32} aria-label="Loading team" /></div>
  return <TeamForm key={revision} teamId={teamId} initial={team} canDelete={canDelete}
    faceitLeagues={faceitLeagues} onSaved={doc => { setTeam(doc); setRevision(n => n + 1) }} saved={revision > 0} />
}

function TeamForm({ teamId, initial: t, canDelete, faceitLeagues, onSaved, saved }: {
  teamId: string | null; initial: Team | null; canDelete: boolean; faceitLeagues: League[]; onSaved: (doc: Team) => void; saved: boolean
}) {
  const isNew = !teamId
  const confirm = useConfirm()
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [conflict, setConflict] = useState(false)
  const [name, setName] = useState(t?.name ?? '')
  const [slug, setSlug] = useState(t?.slug ?? '')
  const [region, setRegion] = useState(t?.region ?? '')
  const [rating, setRating] = useState(t?.rating ?? '')
  const [bio, setBio] = useState(t?.bio ?? '')
  const [active, setActive] = useState(t?.active ?? true)
  const [discordEmoji, setDiscordEmoji] = useState(t?.discordEmoji ?? '')
  const [competitiveRating, setCompetitiveRating] = useState(t?.competitiveRating?.toString() ?? '')
  const [brandingPrimary, setBrandingPrimary] = useState(t?.brandingPrimary ?? '#34d399')
  const [brandingSecondary, setBrandingSecondary] = useState(t?.brandingSecondary ?? '#06b6d4')

  const [managers, setManagers] = useState(() => (t?.manager ?? []).map(member))
  const [coaches, setCoaches] = useState(() => (t?.coaches ?? []).map(member))
  const [captains, setCaptains] = useState(() => (t?.captain ?? []).map(member))
  const [coCaptain, setCoCaptain] = useState(() => member({ person: t?.coCaptain ?? null }))
  const [roster, setRoster] = useState(() => (t?.roster ?? []).map(member))
  const [subs, setSubs] = useState(() => (t?.subs ?? []).map(member))
  const [achievements, setAchievements] = useState(t?.achievements ?? [])

  const [faceitEnabled, setFaceitEnabled] = useState(t?.faceitEnabled ?? false)
  const [faceitTeamId, setFaceitTeamId] = useState(t?.faceitTeamId ?? '')
  const [faceitShowCompetitive, setFaceitShowCompetitive] = useState(t?.faceitShowCompetitiveSection ?? true)
  const [rolePreset, setRolePreset] = useState(t?.rolePreset ?? 'specific')
  const [customRoles, setCustomRoles] = useState(t?.customRoles ?? '')
  const [scheduleTimezone, setScheduleTimezone] = useState(t?.scheduleTimezone ?? '')
  const [nextWeekReleaseDay, setNextWeekReleaseDay] = useState(t?.nextWeekReleaseDay ?? 'friday')
  const [scheduleBlocks, setScheduleBlocks] = useState<Team['scheduleBlocks']>(t?.scheduleBlocks ?? (t ? [] : initialBlocks))
  const [discordThreads, setDiscordThreads] = useState<Record<string, string>>(t?.discordThreads ?? {})
  const [logoId, setLogoId] = useState<number | null>(relationshipId(t?.logo))
  const [logoUrl, setLogoUrl] = useState<string>(t?.logo?.url ?? '')
  const [logoFilename, setLogoFilename] = useState<string>(t?.logo?.filename ?? t?.logoFilename ?? '')
  const [currentFaceitLeague, setCurrentFaceitLeague] = useState(relationshipId(t?.currentFaceitLeague))
  const values = {
    name, slug, region: region || null, rating, bio, active, discordEmoji,
    competitiveRating: competitiveRating ? Number(competitiveRating) : null,
    brandingPrimary, brandingSecondary, logo: logoId,
    manager: managers.map(membership), coaches: coaches.map(membership), captain: captains.map(membership),
    coCaptain: coCaptain.personId,
    roster: roster.map(r => ({ ...membership(r), role: r.role })), subs: subs.map(membership),
    achievements, faceitEnabled, faceitTeamId, faceitShowCompetitiveSection: faceitShowCompetitive,
    currentFaceitLeague, rolePreset, customRoles, scheduleTimezone: scheduleTimezone || null,
    nextWeekReleaseDay, scheduleBlocks, discordThreads,
  }
  // Remount from the saved document so new array rows keep their server IDs.
  const [baseline] = useState(values)
  const fields = (Object.keys(values) as (keyof typeof values)[]).filter(key =>
    JSON.stringify(values[key]) !== JSON.stringify(baseline[key]))
  const dirty = fields.length > 0
  const leaving = useRef(false)
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving.current) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const discard = () => confirm({ message: 'Discard your unsaved team changes?', confirmLabel: 'Discard changes', variant: 'danger' })
  const handleSave = async () => {
    if (saving) return
    setErrorMsg('')
    setConflict(false)
    try {
      if (!name.trim()) throw new Error('Enter a team name.')
      const missing = (!t || fields.includes('roster')) && roster.find(r => !r.role)
      if (missing) throw new Error(`Choose a role for ${missing.personName}.`)
      const duplicate = duplicateMembership(values, isNew ? {} : baseline)
      if (duplicate) throw new Error(duplicate)
      if (fields.includes('achievements') && achievements.some(a => !a.achievement?.trim())) throw new Error('Enter the achievement or remove the empty row.')
      if (fields.includes('scheduleBlocks') && scheduleBlocks.some(b => !b.label?.trim() || !b.startTime || !b.endTime)) throw new Error('Complete the label and both times for each time block.')
      setSaving(true)
      const payload = !t ? values : {
        ...Object.fromEntries(fields.map(key => [key, values[key]])),
        _editorBase: Object.fromEntries(fields.map(key => [key, teamField(key, t[key])])),
      }
      const res = await fetch(teamId ? teamEditorUrl(teamId) : '/api/teams?depth=0', {
        method: teamId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) {
        setConflict(res.status === 409)
        throw new Error(result.errors?.[0]?.message ?? 'Could not save this team. Please try again.')
      }
      const doc = result.doc ?? result
      if (isNew) {
        leaving.current = true
        window.location.href = `/admin/edit-team?id=${doc.id}`
      } else {
        onSaved(doc)
      }
    } catch (err) {
      setSaving(false)
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save')
    }
  }

  const handleDelete = async () => {
    if (!teamId || !await confirm({ message: 'Delete this team? This cannot be undone.', variant: 'danger' })) return
    const deleteError = await requestDelete(`/api/teams/${teamId}`)
    if (deleteError) {
      setErrorMsg(deleteError)
      return
    }
    leaving.current = true
    window.location.href = '/admin/teams'
  }

  const addAchievement = () => setAchievements(p => [...p, { achievement: '' }])
  const addBlock = () => setScheduleBlocks(p => [...p, { label: '', startTime: '', endTime: '' }])

  return (
    <div className="team-editor" style={editorStyles.container}>
      <style>{EDITOR_CSS + `
        .team-editor { container-type: inline-size; overflow-wrap: anywhere; }
        .team-editor-grid > *, .team-editor .person-row > div:first-child, .team-editor .profile-input { min-width: 0; }
        .team-editor .role-select { flex-shrink: 0; }
        @container (max-width: 680px) {
          .team-editor-grid { grid-template-columns: minmax(0, 1fr) !important; }
          .team-editor .profile-card { padding: 14px !important; }
          .team-editor .block-row { grid-template-columns: minmax(0, 1.2fr) repeat(2, minmax(0, 1fr)) auto; gap: 4px; }
          .team-editor .reorder-btn { min-width: 32px; width: 32px; padding: 0; }
        }
        .toggle-switch { position: relative; width: 36px !important; height: 20px !important; min-height: 20px !important; max-height: 20px !important; border-radius: 10px; cursor: pointer; transition: background 0.2s; border: none; padding: 0; display: block; line-height: 0; font-size: 0; flex-shrink: 0; box-sizing: border-box; overflow: hidden; }
        .toggle-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: white; transition: transform 0.2s; display: block; box-sizing: border-box; }
        .toggle-switch.on { background: #34d399; }
        .toggle-switch.on::after { transform: translateX(16px); }
        .toggle-switch.off { background: rgba(255,255,255,0.15); }
        .color-swatch { width: 36px; height: 36px; border-radius: 8px; cursor: pointer; position: relative; overflow: hidden; border: 2px solid rgba(255,255,255,0.1); flex-shrink: 0; }
        .color-swatch input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; }
        .person-row { display: flex; align-items: center; gap: 6px; padding: 3px 0; border-bottom: 1px solid rgba(255,255,255,0.04); min-height: 28px; }
        .person-row:last-child { border-bottom: none; }
        .role-select { background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; color: #e2e8f0; padding: 4px 8px; font-size: 12px; }
        .role-select option { background: #1a1f2e; color: #e2e8f0; }
        .profile-input option { background: #1a1f2e; color: #e2e8f0; }
        select.profile-input { color: #e2e8f0; }
        select.profile-input option { background: #1a1f2e; color: #e2e8f0; padding: 8px; }
        .thread-field { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.04); }
        .block-row { display: grid; grid-template-columns: 1.2fr 1fr 1fr auto; gap: 8px; align-items: center; padding: 4px 0; }
        .team-editor .reorder-btns { display: flex; flex-shrink: 0; }
        .reorder-btn { background: none; border: none; color: rgba(255,255,255,0.5); cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center; transition: color 0.15s; line-height: 0; }
        .reorder-btn:hover:not(:disabled) { color: rgba(255,255,255,1); }
        .reorder-btn:disabled { opacity: 0.15; cursor: default; }
        .team-editor h4 { margin: 16px 0 6px; font-size: 13px; color: #abb9cd; }
        .team-editor .team-actions {
          position: sticky; top: 0; z-index: 60; display: flex; align-items: center;
          flex-wrap: wrap; gap: 8px; padding: 10px 0; margin-bottom: 10px;
          background: #0d101b; border-bottom: 1px solid rgba(255,255,255,.12);
        }
        .team-editor .team-actions a { color: #83d8fa; font-size: 14px; text-decoration: underline; }
        .team-editor .team-actions [role=status] { flex: 1; font-size: 13px; text-align: right; }
        .team-editor .team-actions [role=alert] { flex-basis: 100%; color: #fca5a5; font-size: 14px; }
        .team-editor .team-actions [role=alert] button { margin-left: 8px; text-decoration: underline; }
        .team-editor #team-roster { scroll-margin-top: 110px; }
        .team-editor .member-name { flex: 1; min-width: 0; font-size: 14px; color: #e2e8f0; }
        .team-editor .member-move { font-size: 13px; color: #83d8fa; padding: 4px 8px; white-space: nowrap; border: 1px solid #33475a; background: transparent; border-radius: 6px; cursor: pointer; }
        .team-editor .member-move:hover { background: #162d43; }
        .team-editor .member-row .reorder-btn { min-width: 28px; color: #cbd5e1; }
        .team-editor .member-row button, .team-editor .role-select { min-height: 34px; }
        .team-editor .member-row .remove-btn { min-width: 32px; }
        .team-editor .profile-card { container-type: inline-size; overflow: visible; }
        .team-editor .profile-card:focus-within { position: relative; z-index: 5; }
        .team-editor .member-row .remove-btn { flex-shrink: 0; }
        .team-editor .team-actions a { padding: 10px 0; }
        .team-editor .team-actions .profile-save-btn { min-height: 44px; }
        .team-editor .team-actions .profile-save-btn:disabled { opacity: .65; }
        @container (max-width: 385px) {
          .team-editor .player-row { display: grid; grid-template-columns: minmax(0,1fr) auto auto; gap: 5px; padding: 10px 0; }
          .team-editor .player-row .role-select { margin-left: auto; }
          .team-editor .player-row .member-move { margin-right: auto; }
          .team-editor .player-row .reorder-btns { margin-left: auto; }
          .team-editor .player-row .member-name { grid-column: 1 / 3; font-weight: 600; }
          .team-editor .player-row .role-select { grid-column: 3; }
          .team-editor .player-row .member-move { grid-column: 1; }
          .team-editor .member-row .reorder-btn, .team-editor .member-row .remove-btn { min-width: 40px; }
          .team-editor .player-row .remove-btn { justify-self: end; }
          .team-editor .member-row button, .team-editor .role-select { min-height: 40px; }
          .team-editor .role-select { font-size: 16px; }
          .team-editor .member-row .remove-btn { height: 40px !important; width: 40px !important; }
          .team-editor .person-row input.profile-input { font-size: 16px !important; min-height: 40px; }
        }
      `}</style>

      <Link href="/admin/teams" className="back-link" onClick={async e => {
        if (!dirty) return
        e.preventDefault()
        if (!saving && await discard()) { leaving.current = true; window.location.href = '/admin/teams' }
      }}><ArrowLeft size={14} /> Back to Teams</Link>

      {/* Header */}
      <div style={editorStyles.header} inert={saving}>
        <div style={{ ...editorStyles.headerLeft, minWidth: 0 }}>
          <div style={{ width: 56, height: 56, borderRadius: 12, background: `linear-gradient(135deg, ${brandingPrimary}20, ${brandingSecondary}20)`, border: `2px solid ${brandingPrimary}40`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {logoUrl ? (
              <img loading="lazy" decoding="async" src={logoUrl} alt={name} style={{ width: 40, height: 40, objectFit: 'contain' }} />
            ) : (
              <Shield size={24} style={{ color: brandingPrimary, opacity: 0.5 }} />
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <input
              className="profile-input"
              style={editorStyles.nameInput}
              value={name}
              onChange={e => setName(e.target.value)}
              aria-label="Team name" placeholder="Team name..."
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              {region && <span className="team-tag" style={{ background: 'rgba(99,102,241,0.08)', borderColor: 'rgba(99,102,241,0.2)', color: '#818cf8' }}><Globe size={11} /> {REGIONS.find(r => r.value === region)?.label ?? region}</span>}
              {rating && <span className="team-tag" style={{ background: 'rgba(245,158,11,0.08)', borderColor: 'rgba(245,158,11,0.2)', color: '#fbbf24' }}><Star size={11} /> {rating}</span>}
              <span className="team-tag" style={active ? {} : { background: 'rgba(239,68,68,0.08)', borderColor: 'rgba(239,68,68,0.2)', color: '#f87171' }}>
                {active ? '● Active' : '○ Inactive'}
              </span>
            </div>
          </div>
        </div>
        {teamId && canDelete && <button className="remove-btn" disabled={saving} aria-label="Delete team" onClick={handleDelete}><Trash2 size={14} /></button>}
      </div>
      <div className="team-actions">
        <a href="#team-roster">Roster</a>
        <span role="status">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : saved ? 'Saved' : ''}</span>
        <button className="profile-save-btn" onClick={handleSave} disabled={saving || (!isNew && !dirty)}>
          {saving ? <Loader2 size={16} /> : <Save size={16} />} {isNew ? 'Create Team' : 'Save Changes'}
        </button>
        {errorMsg && <div role="alert">{errorMsg}
          {conflict && <button onClick={async () => {
            if (await discard()) { leaving.current = true; window.location.reload() }
          }}>Reload team</button>}
        </div>}
      </div>

      <fieldset className="team-editor-grid" disabled={saving} style={{ ...editorStyles.grid, minWidth: 0, border: 0, margin: 0, padding: 0 }}>
        {/* ── Left Column ── */}
        <div style={editorStyles.leftColumn}>
          {/* Basic Info */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Shield size={16} /> Basic Info</h3>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Region</label>
              <select className="profile-input" aria-label="Region" value={region} onChange={e => setRegion(e.target.value)} style={{ fontSize: 13 }}>
                <option value="">Select region...</option>
                {REGIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Rating</label>
              <input className="profile-input" aria-label="Team rating" value={rating} onChange={e => setRating(e.target.value)} placeholder='e.g., "FACEIT Masters", "FACEIT Intermediate", "FACEIT Open", "4.5K"' />
            </div>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Slug</label>
              <input className="profile-input" aria-label="Team slug" value={slug} onChange={e => setSlug(e.target.value)} placeholder="auto-generated" />
            </div>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Bio</label>
              <textarea className="profile-input profile-textarea" aria-label="Team bio" value={bio} onChange={e => setBio(e.target.value)} placeholder="Team description..." style={{ minHeight: 80 }} />
            </div>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Emoji</label>
              <input className="profile-input" value={discordEmoji} onChange={e => setDiscordEmoji(e.target.value)} placeholder="e.g. ⚡" style={{ maxWidth: 80 }} maxLength={4} />
            </div>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Logo</label>
              <LogoSearch
                value={logoId}
                currentUrl={logoUrl}
                currentFilename={logoFilename}
                onChange={(id, url, filename) => { setLogoId(id); setLogoUrl(url); setLogoFilename(filename) }}
              />
            </div>
            <div style={{ ...editorStyles.readonlyField, justifyContent: 'space-between' }}>
              <span style={editorStyles.fieldLabel}>Active</span>
              <button role="switch" aria-label="Active team" aria-checked={active} className={`toggle-switch ${active ? 'on' : 'off'}`} onClick={() => setActive(!active)} type="button" />
            </div>
          </div>

          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Users size={16} /> Staff</h3>
            <h4>Managers</h4>
            <MemberList rows={managers} setRows={setManagers} label="Manager" />
            <h4>Coaches</h4>
            <MemberList rows={coaches} setRows={setCoaches} label="Coach" />
            <h4>Captains</h4>
            <MemberList rows={captains} setRows={setCaptains} label="Captain" />
            <h4>Co-captain</h4>
            {coCaptain.personId ? (
              <div className="person-row member-row">
                <span className="member-name">{coCaptain.personName}</span>
                <button className="remove-btn" aria-label={`Remove ${coCaptain.personName} as co-captain`}
                  onClick={() => setCoCaptain(member({ person: null }))}><Trash2 size={14} /></button>
              </div>
            ) : <DiscordMemberPicker value={null} placeholder="Find co-captain by name or Discord ID"
              onChange={(personId, personName) => setCoCaptain({ personId, personName })} />}
          </div>

          <div className="profile-card" id="team-roster" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Gamepad2 size={16} /> Roster</h3>
            <h4>Active Players ({roster.length})</h4>
            <MemberList rows={roster} setRows={setRoster} other={subs} setOther={setSubs} label="Player" active />
            <h4>Substitutes ({subs.length})</h4>
            <MemberList rows={subs} setRows={setSubs} other={roster} setOther={setRoster} label="Sub" />
          </div>

          {/* Achievements */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Trophy size={16} /> Achievements</h3>
            {achievements.map((a, i) => (
              <div className="person-row" key={i}>
                <input className="profile-input" style={{ flex: 1, fontSize: 13, padding: '6px 10px' }} value={a.achievement} onChange={e => setAchievements(p => p.map((x, j) => j === i ? { ...x, achievement: e.target.value } : x))} placeholder='e.g., "FACEIT S5 Champions"' />
                <button className="remove-btn" style={{ width: 24, height: 24 }} onClick={() => setAchievements(p => p.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <button className="add-link-btn" style={{ marginTop: 4, fontSize: 12 }} onClick={addAchievement}>+ Add Achievement</button>
          </div>
        </div>

        {/* ── Right Column ── */}
        <div style={editorStyles.rightColumn}>
          {/* Branding */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Palette size={16} /> Branding</h3>
            <div style={{ display: 'flex', gap: 16, marginBottom: 12 }}>
              <div style={{ flex: 1 }}>
                <label style={editorStyles.fieldLabel}>Primary (Glow)</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                  <div className="color-swatch" style={{ background: brandingPrimary, boxShadow: `0 0 14px ${brandingPrimary}55` }}>
                    <input type="color" aria-label="Primary color" value={brandingPrimary} onChange={e => setBrandingPrimary(e.target.value)} />
                  </div>
                  <input className="profile-input" style={{ fontSize: 12, padding: '4px 8px', fontFamily: 'monospace' }} aria-label="Primary color hex" value={brandingPrimary} onChange={e => setBrandingPrimary(e.target.value)} />
                </div>
              </div>
              <div style={{ flex: 1 }}>
                <label style={editorStyles.fieldLabel}>Secondary (Fill)</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                  <div className="color-swatch" style={{ background: brandingSecondary, boxShadow: `0 0 14px ${brandingSecondary}55` }}>
                    <input type="color" aria-label="Secondary color" value={brandingSecondary} onChange={e => setBrandingSecondary(e.target.value)} />
                  </div>
                  <input className="profile-input" style={{ fontSize: 12, padding: '4px 8px', fontFamily: 'monospace' }} aria-label="Secondary color hex" value={brandingSecondary} onChange={e => setBrandingSecondary(e.target.value)} />
                </div>
              </div>
            </div>
            {/* Preview */}
            <div style={{ padding: 12, borderRadius: 8, background: `linear-gradient(135deg, ${brandingPrimary}15, ${brandingSecondary}15)`, border: `1px solid ${brandingPrimary}30`, textAlign: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--elmt-text-disabled)' }}>Preview</span>
              <div style={{ fontSize: 16, fontWeight: 700, background: `linear-gradient(135deg, ${brandingPrimary}, ${brandingSecondary})`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', marginTop: 4 }}>{name || 'Team Name'}</div>
            </div>
          </div>

          {/* FaceIt Integration */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><ExternalLink size={16} /> FaceIt Integration</h3>
            <div style={{ ...editorStyles.readonlyField, justifyContent: 'space-between' }}>
              <span style={editorStyles.fieldLabel}>FaceIt Enabled</span>
              <button role="switch" aria-label="Enable FACEIT" aria-checked={faceitEnabled} className={`toggle-switch ${faceitEnabled ? 'on' : 'off'}`} onClick={() => setFaceitEnabled(!faceitEnabled)} type="button" />
            </div>
            {faceitEnabled && (
              <>
                <div style={editorStyles.editableField}>
                  <label style={editorStyles.fieldLabel}>Paste FaceIt Team URL</label>
                  <input
                    className="profile-input"
                    placeholder="https://www.faceit.com/en/teams/..."
                    style={{ fontSize: 12 }}
                    onChange={e => {
                      const val = e.target.value.trim()
                      // Extract UUID from FaceIt team URL
                      const uuidMatch = val.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)
                      if (uuidMatch) {
                        setFaceitTeamId(uuidMatch[1])
                        e.target.value = ''
                      }
                    }}
                  />
                  <p style={{ ...editorStyles.fieldHint, margin: '4px 0 0' }}>Paste the full FaceIt team page URL and the ID will be extracted automatically.</p>
                </div>
                <div style={editorStyles.editableField}>
                  <label style={editorStyles.fieldLabel}>Team ID</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input className="profile-input" value={faceitTeamId} onChange={e => setFaceitTeamId(e.target.value)} placeholder="bc03efbc-725a-42f2-..." style={{ fontFamily: 'monospace', fontSize: 12, flex: 1 }} />
                    {faceitTeamId && (
                      <a href={`https://www.faceit.com/en/teams/${faceitTeamId}`} target="_blank" rel="noopener noreferrer" style={{ color: '#34d399', flexShrink: 0 }}>
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                </div>
                <div style={editorStyles.editableField}>
                  <label style={editorStyles.fieldLabel}>FaceIt League</label>
                  <select className="profile-input" aria-label="Current FACEIT league" value={currentFaceitLeague ?? ''} onChange={e => setCurrentFaceitLeague(e.target.value ? Number(e.target.value) : null)} style={{ fontSize: 13 }}>
                    <option value="">Select league...</option>
                    {faceitLeagues.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                  <p style={{ ...editorStyles.fieldHint, margin: '4px 0 0' }}>Current league/season this team is competing in.</p>
                </div>
                <div style={{ ...editorStyles.readonlyField, justifyContent: 'space-between' }}>
                  <span style={editorStyles.fieldLabel}>Show Competitive Section</span>
                  <button role="switch" aria-label="Show competitive section" aria-checked={faceitShowCompetitive} className={`toggle-switch ${faceitShowCompetitive ? 'on' : 'off'}`} onClick={() => setFaceitShowCompetitive(!faceitShowCompetitive)} type="button" />
                </div>
              </>
            )}
          </div>

          {/* Scheduling */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Calendar size={16} /> Scheduling</h3>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Role Preset</label>
              <select className="profile-input" aria-label="Role preset" value={rolePreset} onChange={e => setRolePreset(e.target.value)} style={{ fontSize: 13 }}>
                <option value="specific">Specific (Tank, Hitscan, Flex DPS, MS, FS)</option>
                <option value="generic">Generic (Tank, DPS, Support)</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            {rolePreset === 'custom' && (
              <div style={editorStyles.editableField}>
                <label style={editorStyles.fieldLabel}>Custom Roles</label>
                <input className="profile-input" value={customRoles} onChange={e => setCustomRoles(e.target.value)} placeholder="Tank, DPS, Support" />
              </div>
            )}
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Timezone</label>
              <select className="profile-input" aria-label="Schedule timezone" value={scheduleTimezone} onChange={e => setScheduleTimezone(e.target.value)} style={{ fontSize: 13 }}>
                <option value="">Select timezone...</option>
                {SCHEDULE_TIMEZONES.map(tz => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
              </select>
            </div>
            <div style={editorStyles.editableField}>
              <label style={editorStyles.fieldLabel}>Next Week&apos;s Availability Opens</label>
              <select className="profile-input" aria-label="Next week release day" value={nextWeekReleaseDay} onChange={e => setNextWeekReleaseDay(e.target.value)} style={{ fontSize: 13 }}>
                {RELEASE_DAY_OPTIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
              <p style={editorStyles.fieldHint}>Day of the week when next week&apos;s availability calendar opens for voting. If missed, it releases on the next visit that week.</p>
            </div>
          </div>

          {/* Discord Threads */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Hash size={16} /> Discord Threads</h3>
            {[
              { key: 'availabilityThreadId', label: 'Availability Thread' },
              { key: 'calendarThreadId', label: 'Calendar Thread' },
              { key: 'scheduleThreadId', label: 'Schedule Thread' },
              { key: 'scrimCodesThreadId', label: 'Scrim Codes Thread' },
            ].map(({ key, label }) => (
              <div className="thread-field" key={key}>
                <label style={editorStyles.fieldLabel}>{label}</label>
                <input className="profile-input" style={{ fontFamily: 'monospace', fontSize: 12 }} value={discordThreads[key] ?? ''} onChange={e => setDiscordThreads(p => ({ ...p, [key]: e.target.value }))} placeholder="Discord thread ID..." />
              </div>
            ))}
          </div>

          {/* Schedule Blocks */}
          <div className="profile-card" style={editorStyles.card}>
            <h3 style={editorStyles.cardTitle}><Clock size={16} /> Time Blocks</h3>
            <p style={editorStyles.fieldHint}>Time slots shown on availability calendars. The label is what players see, start/end are 24-hour times (e.g., 18:00 = 6 PM).</p>
            {scheduleBlocks.length > 0 && (
              <div className="block-row" style={{ padding: '0 0 4px', borderBottom: '1px solid rgba(255,255,255,0.06)', marginBottom: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--elmt-text-disabled)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Display Label</span>
                <span style={{ fontSize: 12, color: 'var(--elmt-text-disabled)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Start (24h)</span>
                <span style={{ fontSize: 12, color: 'var(--elmt-text-disabled)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>End (24h)</span>
                <span></span>
              </div>
            )}
            {scheduleBlocks.map((b, i) => (
              <div className="block-row" key={i}>
                <input className="profile-input" style={{ fontSize: 12, padding: '4px 8px' }} value={b.label} onChange={e => setScheduleBlocks(p => p.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} placeholder="6-8 PM" />
                <input className="profile-input" style={{ fontSize: 12, padding: '4px 8px' }} value={b.startTime} onChange={e => setScheduleBlocks(p => p.map((x, j) => j === i ? { ...x, startTime: e.target.value } : x))} placeholder="18:00" />
                <input className="profile-input" style={{ fontSize: 12, padding: '4px 8px' }} value={b.endTime} onChange={e => setScheduleBlocks(p => p.map((x, j) => j === i ? { ...x, endTime: e.target.value } : x))} placeholder="20:00" />
                <button className="remove-btn" style={{ width: 24, height: 24 }} onClick={() => setScheduleBlocks(p => p.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <button className="add-link-btn" style={{ marginTop: 4, fontSize: 12 }} onClick={addBlock}>+ Add Block</button>
          </div>

          {/* Quick Links */}
          {teamId && (
            <div className="profile-card" style={editorStyles.card}>
              <h3 style={editorStyles.cardTitle}><ExternalLink size={16} /> Quick Links</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <a href={`/teams/${t?.slug ?? slug}`} target="_blank" rel="noopener noreferrer" style={editorStyles.quickLink}>
                  <Eye size={14} /> View on Site
                </a>
              </div>
            </div>
          )}
        </div>
      </fieldset>
    </div>
  )
}
