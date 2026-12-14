'use client'

import { useEffect, useState } from 'react'

/** Only expose results for the current URL, including during Back and rapid filter changes. */
export function useStats<T>(url: string | null) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ url: string; attempt: number; data?: T; error?: string }>()
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      try {
        const response = await fetch(url, { signal })
        const body = await response.json()
        if (signal.aborted) return
        if (!response.ok || body.error) {
          setResult({ url, attempt, error: typeof body.error === 'string' ? body.error : 'Could not load stats.' })
        } else {
          setResult({ url, attempt, data: body })
        }
      } catch {
        if (!signal.aborted) setResult({ url, attempt, error: 'Could not load stats. Please try again.' })
      }
    }
    void load()
    return () => controller.abort()
  }, [url, attempt])

  const current = result && result.url === url && result.attempt === attempt ? result : undefined
  return {
    loading: !!url && !current,
    data: current?.data,
    error: current?.error,
    retry: () => setAttempt(n => n + 1),
  }
}
