'use client'

import { useAuth } from '@payloadcms/ui'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { Person } from '@/payload-types'
import { deserializeAccess, type ResolvedAccess, type SerializedAccess } from './resolve'

type Snapshot = {
  personId: number | null
  access: ResolvedAccess | null
  loading: boolean
  at: number
}

const TTL_MS = 15_000
const empty: Snapshot = { personId: null, access: null, loading: false, at: 0 }
let current = empty
let pending: AbortController | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function publish(next: Snapshot) {
  current = next
  listeners.forEach((listener) => listener())
}

async function load(personId: number | null, force = false) {
  if (typeof window === 'undefined') return
  const sameUser = current.personId === personId
  if (sameUser && !force && (pending || (current.access && Date.now() - current.at < TTL_MS)))
    return
  pending?.abort()
  if (personId === null) {
    pending = null
    if (current !== empty) publish(empty)
    return
  }

  const request = new AbortController()
  pending = request
  publish({ personId, access: sameUser ? current.access : null, loading: true, at: 0 })
  let access: ResolvedAccess | null = null
  try {
    const response = await fetch('/api/access/me', {
      credentials: 'include',
      signal: request.signal,
    })
    if (response.ok) {
      const body: SerializedAccess = await response.json()
      if (body.personId === personId) access = deserializeAccess(body)
    }
  } catch {
    // Fail closed. A retry, new mount or focus can recheck immediately.
  }
  if (request !== pending) return
  pending = null
  publish({ personId, access, loading: false, at: Date.now() })
}

const getSnapshot = () => current
const getServerSnapshot = () => empty

/** Share permissions across mounted panels. Revalidate stale data on mount and focus. */
export function useAccess() {
  const { user } = useAuth<Person>()
  const personId = user?.id ?? null
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const refresh = useCallback(() => {
    void load(personId, true)
  }, [personId])
  useEffect(() => {
    const check = () => {
      void load(personId)
    }
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [personId])

  // Auth changes render before effects run. Never show the previous viewer's controls.
  const matches = personId === snapshot.personId
  return {
    access: matches ? snapshot.access : null,
    loading: personId !== null && (!matches || snapshot.loading),
    refresh,
  }
}
