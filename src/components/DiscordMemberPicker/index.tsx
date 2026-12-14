'use client'

import React, { useEffect, useRef, useState } from 'react'

interface PersonHit { id: number; name: string; isInactive?: boolean }
interface MemberHit {
  id: string
  username: string
  displayName: string
  nickname: string | null
  avatar: string | null
  servers: string[]
  person: { id: number; name: string; teams: string[] } | null
}

interface Props {
  value: number | null
  onChange: (id: number | null, name: string) => void
  placeholder?: string
  autoFocus?: boolean
  excludedIds?: (number | null)[]
  /** Name the caller already has for `value`; saves a /api/people/:id round trip per picker. */
  initialName?: string | null
  /** When set, picking a Discord member calls this instead of creating a person via from-discord, and the People group is hidden. */
  onPickDiscord?: (discordId: string) => void
}

const avatarUrl = (m: MemberHit) =>
  m.avatar ? `https://cdn.discordapp.com/avatars/${m.id}/${m.avatar}.png?size=32` : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(m.id) >> 22n) % 6}.png`

/**
 * One picker for every place a person is attached. Existing People rows are searched by name;
 * Discord members are searched across every registered server. Picking a Discord member with
 * no row creates one (Discord ID set server-side).
 */
export default function DiscordMemberPicker({ value, onChange, placeholder, onPickDiscord, initialName, autoFocus, excludedIds = [] }: Props) {
  const [search, setSearch] = useState('')
  const [people, setPeople] = useState<PersonHit[]>([])
  const [members, setMembers] = useState<MemberHit[]>([])
  const [displayName, setDisplayName] = useState(initialName ?? '')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const discordOnly = !!onPickDiscord
  const searchBox = useRef<HTMLInputElement>(null)
  const [above, setAbove] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    if (value && !displayName) {
      fetch(`/api/people/${value}?depth=0`).then((r) => r.json()).then((d) => setDisplayName(d.name ?? '')).catch(() => {})
    }
  }, [value, displayName])

  useEffect(() => {
    const q = search.trim()
    if (q.length < 2) return
    const controller = new AbortController()
    const { signal } = controller
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      const isId = /^\d{17,19}$/.test(q)
      const read = async (url: string) => {
        const res = await fetch(url, { signal })
        if (isId && res.status === 404) return {}
        if (!res.ok) throw new Error('Search unavailable')
        return res.json()
      }
      const [p, m] = await Promise.allSettled([
        discordOnly || isId ? null : read(`/api/people?where[name][contains]=${encodeURIComponent(q)}&where[isInactive][not_equals]=true&limit=20&depth=0`),
        isId ? read(`/api/discord/members/${q}`).then(body => ({
          results: body.profile ? [{ ...body.profile, nickname: null, person: body.person ?? null }] : [],
        })) : read(`/api/discord/members?q=${encodeURIComponent(q)}`),
      ])
      if (signal.aborted || mine !== seq.current) return
      const bounds = searchBox.current?.getBoundingClientRect()
      setAbove(!!bounds && bounds.top > 300 && window.innerHeight - bounds.bottom < 245)
      setPeople(p.status === 'fulfilled' ? p.value?.docs ?? [] : [])
      setMembers(m.status === 'fulfilled' ? m.value?.results ?? [] : [])
      if (p.status === 'rejected' || m.status === 'rejected') {
        setError(p.status === 'rejected' ? 'People search unavailable.' : 'Discord lookup unavailable.')
      }
      setSearching(false)
      setSearched(true)
    }, 250)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [search, discordOnly])

  const changeSearch = (text: string) => {
    seq.current++
    setSearch(text)
    setSearching(text.trim().length >= 2)
    setSearched(false)
    setError('')
    setPeople([])
    setMembers([])
  }

  const pickPerson = (id: number, name: string) => {
    if (excludedIds.includes(id)) {
      setOpen(false)
      setError('This person is already listed.')
      return
    }
    onChange(id, name)
    setDisplayName(name)
    changeSearch('')
    setOpen(false)
  }

  const pickMember = async (m: MemberHit) => {
    if (onPickDiscord) {
      onPickDiscord(m.id)
      changeSearch('')
      setOpen(false)
      return
    }
    if (m.person) return pickPerson(m.person.id, m.person.name)
    setOpen(false)
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/people/from-discord', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discordId: m.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Failed to create person')
      pickPerson(data.person.id, data.person.name)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (value && displayName) return <span style={{ fontSize: 13, color: '#e2e8f0' }}>{displayName}</span>

  const available = people.filter(p => !excludedIds.includes(p.id))
  const matches = members.filter(m => !m.person || !excludedIds.includes(m.person.id))
  const row: React.CSSProperties = { width: '100%', textAlign: 'left', background: 'transparent', border: 0, padding: '8px 12px', fontSize: 13, color: '#e2e8f0', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid rgba(255,255,255,0.04)' }
  const heading: React.CSSProperties = { padding: '6px 12px', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: 'var(--elmt-text-disabled)' }

  return (
    <div style={{ position: 'relative' }} onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
    }} onKeyDown={e => {
      if (e.key === 'Escape') setOpen(false)
    }}>
      <input
        className="profile-input"
        style={{ fontSize: 13, padding: '6px 10px' }}
        ref={searchBox}
        autoFocus={autoFocus}
        aria-label={placeholder || 'Search people or Discord members'}
        value={search}
        onChange={(e) => { changeSearch(e.target.value); setOpen(true) }}
        onFocus={e => {
          const bounds = e.currentTarget.getBoundingClientRect()
          setAbove(bounds.top > 300 && window.innerHeight - bounds.bottom < 245)
          setOpen(true)
        }}
        placeholder={placeholder ?? 'Search people or Discord members...'}
        disabled={busy}
      />
      {error && <div style={{ color: '#f87171', fontSize: 12, marginTop: 4 }}>{error}</div>}
      {open && searching && <div role="status">Searching…</div>}
      {open && searched && !matches.length && !available.length && (
        <div role="status">{people.length || members.length ? 'Already listed. Check the existing entries.' : !error ? 'No matches found.' : 'No results available.'}</div>
      )}
      {open && (available.length > 0 || matches.length > 0) && (
        <div style={{ position: 'absolute', ...(above ? { bottom: '100%' } : { top: '100%' }), left: 0, right: 0, background: '#1e293b', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, maxHeight: 'min(35dvh, 320px)', overflowY: 'auto', zIndex: 50 }}>
          {!onPickDiscord && available.length > 0 && <div style={heading}>People</div>}
          {!onPickDiscord && available.map((p) => (
            <button type="button" key={`p-${p.id}`} style={row} onMouseDown={e => e.preventDefault()} onClick={() => pickPerson(p.id, p.name)}>
              {p.name}
            </button>
          ))}
          {matches.length > 0 && <div style={heading}>Discord members</div>}
          {matches.map((m) => (
            <button type="button" key={`m-${m.id}`} style={row} onMouseDown={e => e.preventDefault()} onClick={() => void pickMember(m)}>
              <img loading="lazy" decoding="async" src={avatarUrl(m)} alt="" width={20} height={20} style={{ borderRadius: '50%' }} />
              <span style={{ flex: 1 }}>
                {m.displayName} <span style={{ opacity: 0.5 }}>@{m.username}</span>
                {m.nickname && <span style={{ opacity: 0.5 }}> ({m.nickname})</span>}
              </span>
              <span style={{ fontSize: 12, color: m.person ? '#34d399' : 'rgba(255,255,255,0.5)' }}>
                {m.person ? `In system: ${m.person.name}${m.person.teams.length ? ` (${m.person.teams.join(', ')})` : ''}` : 'New'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
