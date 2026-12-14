'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { CalendarItem, Department } from './types'
import { fetchAllDocs } from '@/admin-kit/fetchAll'
import { addDays, dueDateAsLocalDate, isDateOnly } from '@/utilities/taskDueDate'
import { taskHref } from './range'

interface UseUnifiedCalendarDataOptions {
  startDate: Date
  endDate: Date
  readTasks?: boolean
}

export type CalendarLane = 'tasks' | 'matches' | 'events'

interface UseUnifiedCalendarDataReturn {
  /** Every item in range, all departments. Filter client-side; it is cheap and avoids refetching. */
  items: CalendarItem[]
  loading: boolean
  /** Fatal: nothing could be loaded. */
  error: string | null
  /** Lanes that answered with an error (usually 403 for a role that cannot read them). */
  unavailable: CalendarLane[]
  refetch: () => void
}

async function readLane(url: string, init: RequestInit): Promise<{ docs: any[] } | null> {
  try {
    return { docs: await fetchAllDocs(url, { init }) }
  } catch {
    return null
  }
}

/**
 * Loads tasks, matches and org events for the rendered range.
 *
 * - One request set per range. Department filtering happens in the view.
 * - Overlapping fetches are cancelled with AbortController, so rapid Next / Previous
 *   never leaves stale data on screen.
 * - A lane that fails (403 for staff outside a department, 500) is reported in
 *   `unavailable` instead of silently rendering as "nothing scheduled".
 * - Social posts are no longer a lane: they are planned as social-media tasks.
 */
export function useUnifiedCalendarData({ startDate, endDate, readTasks = true }: UseUnifiedCalendarDataOptions): UseUnifiedCalendarDataReturn {
  const [items, setItems] = useState<CalendarItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState<CalendarLane[]>([])
  const [version, setVersion] = useState(0)

  const startISO = useMemo(() => startDate.toISOString(), [startDate])
  const endISO = useMemo(() => endDate.toISOString(), [endDate])
  const abortRef = useRef<AbortController | null>(null)

  const refetch = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const { signal } = controller

    setLoading(true)
    setError(null)
    setUnavailable([])

    const run = async () => {
      const opts: RequestInit = { credentials: 'include', signal }
      const [tasks, matches, events] = await Promise.all([
        !readTasks ? { docs: [] } : readLane(
          `/api/tasks?${new URLSearchParams({
            'where[dueDate][greater_than_equal]': addDays(new Date(startISO), -1).toISOString(),
            'where[dueDate][less_than_equal]': addDays(new Date(endISO), 1).toISOString(),
            'where[archived][not_equals]': 'true',
            sort: 'dueDate',
            depth: '0',
          })}`,
          opts,
        ),
        readLane(
          `/api/matches?` +
            `where[date][greater_than_equal]=${encodeURIComponent(startISO)}&` +
            `where[date][less_than_equal]=${encodeURIComponent(endISO)}&` +
            `where[status][not_equals]=cancelled&` +
            `sort=date&depth=0`,
          opts,
        ),
        readLane(
          `/api/global-calendar-events?` +
            `where[or][0][and][0][dateStart][less_than_equal]=${encodeURIComponent(endISO)}&` +
            `where[or][0][and][1][dateEnd][greater_than_equal]=${encodeURIComponent(startISO)}&` +
            `where[or][1][and][0][dateStart][less_than_equal]=${encodeURIComponent(endISO)}&` +
            `where[or][1][and][1][dateStart][greater_than_equal]=${encodeURIComponent(startISO)}&` +
            `where[or][1][and][2][dateEnd][exists]=false&` +
            `sort=dateStart&depth=0`,
          opts,
        ),
      ])

      if (signal.aborted) return

      const missing: CalendarLane[] = []
      if (!tasks) missing.push('tasks')
      if (!matches) missing.push('matches')
      if (!events) missing.push('events')
      if (missing.length === 3) {
        throw new Error('Calendar data could not be loaded. Please try again.')
      }

      const out: CalendarItem[] = []

      for (const task of tasks?.docs ?? []) {
        if (!task.dueDate) continue
        const dateOnly = isDateOnly(task.dueDate)
        const date = dateOnly ? dueDateAsLocalDate(task.dueDate) : new Date(task.dueDate)
        if (!date || date.getTime() < Date.parse(startISO) || date.getTime() > Date.parse(endISO)) continue
        out.push({
          id: String(task.id),
          type: 'task',
          title: task.title || 'Untitled task',
          date,
          dateOnly,
          department: task.department as Department,
          status: task.status,
          priority: task.priority,
          href: taskHref(task.department, task.id),
          meta: { requestedByDepartment: task.requestedByDepartment, taskType: task.taskType, isRequest: task.isRequest, postType: task.postType, platform: task.platform },
        })
      }

      for (const match of matches?.docs ?? []) {
        if (!match.date) continue
        out.push({
          id: String(match.id),
          type: 'match',
          title: match.title || 'Match',
          date: new Date(match.date),
          department: 'production',
          status: match.status,
          href: `/admin/collections/matches/${match.id}`,
          meta: { opponent: match.opponent, league: match.league, region: match.region },
        })
      }

      for (const event of events?.docs ?? []) {
        if (!event.dateStart) continue
        out.push({
          id: String(event.id),
          type: 'calendar-event',
          title: event.title || 'Event',
          date: new Date(event.dateStart),
          dateEnd: event.dateEnd ? new Date(event.dateEnd) : undefined,
          department: 'competitive',
          status: undefined,
          href: `/admin/edit-event?id=${event.id}`,
          meta: {
            eventType: event.eventType,
            internalEventType: event.internalEventType,
            region: event.region,
            links: event.links,
            description: event.description,
          },
        })
      }

      out.sort((a, b) => a.date.getTime() - b.date.getTime())
      setItems(out)
      setUnavailable(missing)
    }

    run()
      .catch((err: unknown) => {
        if (signal.aborted) return
        console.error('Error fetching calendar data:', err)
        setError(err instanceof Error ? err.message : 'Failed to fetch calendar data')
        setItems([])
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [startISO, endISO, version, readTasks])

  return { items, loading, error, unavailable, refetch }
}
