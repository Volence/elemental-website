import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchAllDocs } from '@/admin-kit/fetchAll'
import { scheduleDayStart } from '@/utilities/productionSchedulePost'

/** Keep the lead's views on the same Eastern day and include every page of a slot. */
export function useProductionMatches<T>({ archived = false, covered = false } = {}) {
  const [matches, setMatches] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const pending = useRef<AbortController | null>(null)

  const fetchMatches = useCallback(async () => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    setLoadError(false)
    try {
      const query = new URLSearchParams({
        productionOnly: 'true',
        'where[date][greater_than_equal]': scheduleDayStart().toISOString(),
        'where[status][equals]': 'scheduled',
        sort: 'date,id',
        depth: '2',
      })
      if (!archived) query.set('where[productionWorkflow.isArchived][not_equals]', 'true')
      if (covered) query.set('where[productionWorkflow.coverageStatus][in]', 'partial,full')
      const rows = await fetchAllDocs<T>(`/api/matches?${query}`, { pageSize: 100, init: { signal: controller.signal } })
      if (!controller.signal.aborted) setMatches(rows)
    } catch (error) {
      if (controller.signal.aborted) return
      console.error('Could not load production matches', error)
      setLoadError(true)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [archived, covered])

  useEffect(() => {
    void fetchMatches()
    return () => pending.current?.abort()
  }, [fetchMatches])

  return { matches, setMatches, loading, loadError, fetchMatches }
}
