import React, { useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useUrlParamState } from '@/admin-kit'
import { mondayKey } from '@/utilities/productionSchedulePost'

export function useProductionWeek<T extends { date: string }>(matches: T[], single = false) {
  const [selection, changeWeek] = useUrlParamState('week', '')
  const [, select] = useUrlParamState('match', '')
  const setWeek = (key: string) => {
    select('')
    changeWeek(key)
  }
  const grouped = useMemo(() => {
    const byWeek = new Map<string, T[]>()
    for (const match of matches) {
      const key = mondayKey(new Date(match.date))
      if (!byWeek.has(key)) byWeek.set(key, [])
      byWeek.get(key)!.push(match)
    }
    return byWeek
  }, [matches])
  const weeks = [...grouped.keys()].sort()
  const chosen =
    /^\d{4}-\d{2}-\d{2}$/.test(selection) && Number.isFinite(Date.parse(selection)) ? selection : ''
  const week = chosen || (single ? mondayKey(new Date()) : '')
  if (week && !grouped.has(week)) weeks.push(week)
  return { week, setWeek, weeks: weeks.sort(), visible: week ? (grouped.get(week) ?? []) : matches }
}

export function weekLabel(start: string) {
  const day = new Date(start + 'T12:00:00Z')
  const format = () =>
    day.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
  const monday = format()
  day.setUTCDate(day.getUTCDate() + 6)
  return `${monday} – ${format()}, ${day.getUTCFullYear()}`
}

export function ProductionWeekFilter({
  week,
  weeks,
  setWeek,
  single = false,
}: {
  week: string
  weeks: string[]
  setWeek: (key: string) => void
  single?: boolean
}) {
  const index = weeks.indexOf(week)
  return (
    <div className="pw-week">
      <button
        type="button"
        aria-label="Previous available week"
        disabled={index < 1}
        onClick={() => setWeek(weeks[index - 1])}
      >
        <ChevronLeft size={15} />
      </button>
      <select
        aria-label="Broadcast week (ET)"
        value={week}
        onChange={(e) => setWeek(e.target.value)}
      >
        {!single && <option value="">All upcoming weeks</option>}
        {weeks.map((key) => (
          <option key={key} value={key}>
            {weekLabel(key)}
          </option>
        ))}
      </select>
      <button
        type="button"
        aria-label="Next available week"
        disabled={index + 1 >= weeks.length}
        onClick={() => setWeek(weeks[index + 1])}
      >
        <ChevronRight size={15} />
      </button>
      <span>ET</span>
    </div>
  )
}
