'use client'

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import type { SchedulePageData, ScheduleTab } from './types'

export type WeekView = 'current' | 'next'

interface ScheduleContextValue {
  data: SchedulePageData
  activeTab: ScheduleTab
  setActiveTab: (tab: ScheduleTab) => void
  weekView: WeekView
  setWeekView: (view: WeekView) => void
  viewedCalendar: any | null
  refreshData: () => Promise<void>
  availabilityDirty: boolean
  setAvailabilityDirty: (dirty: boolean) => void
  buildDirty: boolean
  setBuildDirty: (dirty: boolean) => void
}

const ScheduleContext = createContext<ScheduleContextValue | null>(null)

export function useSchedule() {
  const ctx = useContext(ScheduleContext)
  if (!ctx) throw new Error('useSchedule must be used within ScheduleProvider')
  return ctx
}

interface ScheduleProviderProps {
  initialData: SchedulePageData
  initialTab: ScheduleTab
  children: React.ReactNode
}

export function ScheduleProvider({ initialData, initialTab, children }: ScheduleProviderProps) {
  const [data, setData] = useState<SchedulePageData>(initialData)
  const [activeTab, setActiveTab] = useState<ScheduleTab>(initialTab)
  const [weekView, setWeekView] = useState<WeekView>(initialData.nextWeekCalendar ? 'next' : 'current')
  const [buildDirty, setBuildDirty] = useState(false)

  const [availabilityDirty, setAvailabilityDirty] = useState(false)
  const latestRefresh = useRef(0)
  useEffect(() => {
    if (!availabilityDirty && !buildDirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [availabilityDirty, buildDirty])

  const viewedCalendar = weekView === 'next' && data.nextWeekCalendar
    ? data.nextWeekCalendar
    : data.activeCalendar

  const refreshData = useCallback(async () => {
    const requestId = ++latestRefresh.current
    try {
      const res = await fetch(`/api/schedule/${data.team.slug}`)
      if (res.ok) {
        const newData = await res.json()
        if (latestRefresh.current === requestId) setData(newData)
      }
    } catch (err) {
      console.error('Failed to refresh schedule data:', err)
    }
  }, [data.team.slug])

  return (
    <ScheduleContext.Provider value={{ data, activeTab, setActiveTab, weekView, setWeekView, viewedCalendar, refreshData, availabilityDirty, setAvailabilityDirty, buildDirty, setBuildDirty }}>
      {children}
    </ScheduleContext.Provider>
  )
}
