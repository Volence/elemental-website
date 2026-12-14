import { useCallback, useEffect, useState } from 'react'
import type { Rotation } from '@/utilities/broadcastRotation'

export function useRotation() {
  const [data, setData] = useState<{ teams: Rotation[]; now: Date }>()
  const [error, setError] = useState(false)
  const [request, setRequest] = useState(0)
  const retry = useCallback(() => setRequest((v) => v + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    fetch('/api/production/rotation', { cache: 'no-store', signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error()
        const payload = await r.json()
        if (!controller.signal.aborted)
          setData({ teams: payload.teams, now: new Date(payload.now) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [request])
  return { data, error, retry }
}
