import React, { useMemo, useState } from 'react'
import { mondayKey } from '@/utilities/productionSchedulePost'

export function useProductionWeek<T extends { date: string }>(matches: T[]) {
  const [selection, setWeek] = useState('')
  const grouped = useMemo(() => {
    const byWeek = new Map<string, T[]>()
    for (const match of matches) {
      const key = mondayKey(new Date(match.date))
      if (!byWeek.has(key)) byWeek.set(key, [])
      byWeek.get(key)!.push(match)
    }
    return byWeek
  }, [matches])
  // A refresh may remove the last match in the chosen week. Never silently
  // widen a lead's preview (and Discord post) to every upcoming week.
  const weeks = [...grouped.keys()]
  if (selection && !grouped.has(selection)) weeks.push(selection)
  return { week: selection, setWeek, weeks: weeks.sort(), visible: selection ? grouped.get(selection) ?? [] : matches }
}

function weekLabel(start: string) {
  const day = new Date(start + 'T12:00:00Z')
  const format = () => day.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
  const monday = format()
  day.setUTCDate(day.getUTCDate() + 6)
  return `${monday} – ${format()}, ${day.getUTCFullYear()}`
}

export function ProductionWeekFilter({ week, weeks, setWeek }: {
  week: string; weeks: string[]; setWeek: (key: string) => void
}) {
  if (!week && weeks.length < 2) return null
  return (
    <label className="production-week-filter">
      Broadcast week (ET)
      <select value={week} onChange={e => setWeek(e.target.value)}>
        <option value="">All upcoming weeks</option>
        {weeks.map(key => <option key={key} value={key}>{weekLabel(key)}</option>)}
      </select>
    </label>
  )
}
