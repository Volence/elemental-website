import React from 'react'
import { useUrlParamState } from '@/admin-kit'
import { TeamLogo } from '@/components/TeamLogo'
import {
  type ScheduleMatch,
  mondayKey,
  homeTeamName,
  opponentName,
} from '@/utilities/productionSchedulePost'
import { cleanMatchTitle } from '@/utilities/teamName'
import { CircleCheck, CircleDashed, CircleDot } from 'lucide-react'

export function useProductionNavigation() {
  const [, tab] = useUrlParamState('tab', '')
  const [match, select] = useUrlParamState('match', '')
  const [, week] = useUrlParamState('week', '')
  function open(view: string, m?: Pick<ScheduleMatch, 'id' | 'date'>) {
    if (m) week(mondayKey(new Date(m.date)))
    select(m ? String(m.id) : '')
    tab(view)
  }
  return { matchId: Number(match), select, open }
}

export const coverageNames = { none: 'Unstaffed', partial: 'Partial', full: 'Covered' }
export function Coverage({ status }: { status?: string | null }) {
  const s = status === 'full' || status === 'partial' ? status : 'none'
  const Icon = s === 'full' ? CircleCheck : s === 'partial' ? CircleDot : CircleDashed
  return (
    <span className={`pw-status is-${s}`}>
      <Icon size={14} />
      {coverageNames[s]}
    </span>
  )
}

export function MatchName({ match }: { match: ScheduleMatch }) {
  const first = match.team1Type !== 'external' && (match.team1Internal || match.team)
  const second = match.team2Type !== 'external' && match.team2Internal
  const team = (first || second) as { logo?: unknown; logoFilename?: string } | number | undefined
  const matchup = homeTeamName(match) !== 'TBD' && !match.isTournamentSlot
  return (
    <span className="pw-name">
      {team && typeof team === 'object' && (
        <TeamLogo src={team.logo} logoFilename={team.logoFilename} alt="" width={28} height={28} />
      )}
      <span>
        {matchup ? (
          <>
            <b>{homeTeamName(match)}</b> <span className="pw-vs">vs</span> {opponentName(match)}
          </>
        ) : (
          cleanMatchTitle(match.title || 'Tournament slot')
        )}
      </span>
    </span>
  )
}

export const localSlot = (date: string) =>
  new Date(date).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })

export function groupBySlot<T extends { date: string }>(rows: T[]) {
  const slots = new Map<string, T[]>()
  for (const row of rows) {
    const key = new Date(row.date).toISOString()
    if (!slots.has(key)) slots.set(key, [])
    slots.get(key)!.push(row)
  }
  return Array.from(slots.entries())
}

export function lobbyUrl(value?: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    if (
      url.protocol === 'https:' &&
      (url.hostname === 'faceit.com' || url.hostname.endsWith('.faceit.com'))
    )
      return url.href
  } catch {
    /* Codes can still be copied. */
  }
  return null
}
