'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useAuth } from '@payloadcms/ui'
import { AlertTriangle, ArrowRight, CalendarDays, ClipboardList, Inbox, Swords, BookOpen } from 'lucide-react'
import type { Person } from '@/payload-types'
import { Badge, EmptyState, ErrorState, LoadingState, SectionCard, StatCard, formatDateTime, formatRelative } from '@/admin-kit'
import type { BadgeTone } from '@/admin-kit'
import { buildNavAreas, type NavArea } from '@/components/AdminNav/buildNav'
import { useAccess } from '@/access/useAccess'
import { formatDueDateTime } from '@/utilities/taskDueDate'
import { taskHref } from '@/components/UnifiedCalendar/range'
import { DEPARTMENT_LABEL, greeting, isOverdue, mergeUpcoming, type DashboardSummary, type Department, type TaskLite } from './summary'

const PRIORITY_TONE: Record<string, BadgeTone> = { urgent: 'danger', high: 'warning', medium: 'info', low: 'neutral' }

function TaskRow({ task, showDepartment }: { task: TaskLite; showDepartment?: boolean }) {
  const overdue = isOverdue(task)
  return (
    <li className="dash__row">
      <Link href={taskHref(task.department, task.id)} className="dash__row-main">
        <span className="dash__row-title">{task.title}</span>
        <span className="dash__row-meta">
          {showDepartment && task.department && <Badge size="sm">{DEPARTMENT_LABEL[task.department as Department] ?? task.department}</Badge>}
          {task.isRequest && task.requestedByDepartment && (
            <Badge size="sm" tone="accent">from {DEPARTMENT_LABEL[task.requestedByDepartment as Department] ?? task.requestedByDepartment}</Badge>
          )}
          {task.priority && task.priority !== 'medium' && (
            <Badge size="sm" tone={PRIORITY_TONE[task.priority] ?? 'neutral'} uppercase>{task.priority}</Badge>
          )}
          {task.dueDate && (
            <span className={`dash__due${overdue ? ' dash__due--overdue' : ''}`} title={formatDueDateTime(task.dueDate)}>
              {overdue ? 'Overdue, ' : 'Due '}{formatDueDateTime(task.dueDate)}
            </span>
          )}
        </span>
      </Link>
    </li>
  )
}

function AreasGrid({ areas }: { areas: NavArea[] }) {
  if (areas.length === 0) return null
  return (
    <div className="dash__areas">
      {areas.map((area) => (
        <section key={area.id} className="dash__area" data-area={area.id}>
          <h3 className="dash__area-title">{area.label}</h3>
          <ul className="dash__area-links">
            {area.items.map((item) => (
              <li key={item.id}>
                <Link href={item.href}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/**
 * The admin landing page: what needs you, what is coming up, where to go.
 * One request (/api/dashboard-summary) instead of eight widgets each fetching.
 */
type DashboardProps = { visibleEntities: { collections: string[]; globals: string[] } }

const BeforeDashboard = (props: DashboardProps) => {
  const { user } = useAuth<Person>()
  return user ? <ViewerDashboard key={user.id} {...props} /> : null
}

function ViewerDashboard({ visibleEntities }: DashboardProps) {
  const { user } = useAuth<Person>()
  const { access, loading, refresh } = useAccess()
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Viewer-local hour, known only after mount (see greeting()).
  const [hour, setHour] = useState<number | null>(null)
  useEffect(() => {
    setHour(new Date().getHours())
  }, [])

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch(`/api/dashboard-summary?offset=${new Date().getTimezoneOffset()}`, { credentials: 'include' })
      if (!res.ok) throw new Error(`Could not load your dashboard (HTTP ${res.status})`)
      setSummary(await res.json())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your dashboard')
    }
  }, [])

  useEffect(() => {
    if (user?.id) void load()
  }, [user?.id, load])

  const [guideCardHidden, setGuideCardHidden] = useState(false)
  const dismissGuideCard = async () => {
    setGuideCardHidden(true)
    try {
      await fetch('/api/my-guides/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ dismissedCard: true }),
      })
    } catch {
      /* the card is hidden for this visit either way */
    }
  }

  const areas = useMemo(() => buildNavAreas({ access, ...visibleEntities })
    .filter((a) => a.id !== 'me'), [access, visibleEntities])

  if (!user) return null
  if (!access) return loading
    ? <LoadingState rows={6} />
    : <ErrorState message="Could not load your permissions." onRetry={refresh} />

  const upcoming = summary ? mergeUpcoming(summary.upcoming.matches, summary.upcoming.events) : []

  return (
    <div className="dash">
      <header className="dash__header">
        <div>
          <h2 className="dash__greeting">{greeting(hour, user.name)}</h2>
          <p className="dash__subtitle">
            {summary
              ? summary.tasks.mine.length === 0
                ? 'Nothing is waiting on you right now.'
                : `${summary.tasks.mine.length} open task${summary.tasks.mine.length === 1 ? '' : 's'}${summary.tasks.overdueMine ? `, ${summary.tasks.overdueMine} overdue` : ''}.`
              : error
                ? 'Could not load your dashboard.'
                : 'Loading what needs you…'}
          </p>
        </div>
        <Link href="/admin/calendar" className="ps-btn ps-btn-ghost dash__header-action">
          <CalendarDays size={14} aria-hidden /> Open calendar
        </Link>
      </header>

      {summary?.guides && summary.guides.available > 0 && !summary.guides.dismissed && !guideCardHidden && (
        <div className="dash__guide-card" role="note">
          <BookOpen size={18} aria-hidden />
          <div className="dash__guide-card-text">
            <strong>New here? Start with your guides.</strong>
            <span>
              {summary.guides.available} guide{summary.guides.available === 1 ? '' : 's'} match your role: how the admin works, your tools, and what to do each week. They stay under Me &gt; Guides whenever you need them.
            </span>
          </div>
          <div className="dash__guide-card-actions">
            <Link href="/admin/guides" className="ps-btn ps-btn-primary">Open guides</Link>
            <button type="button" className="ps-btn ps-btn-ghost" onClick={() => void dismissGuideCard()}>Hide</button>
          </div>
        </div>
      )}

      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !summary ? (
        <LoadingState rows={6} />
      ) : (
        <>
          {summary.attention && (
            <div className="dash__stats">
              <StatCard
                label="Unresolved errors"
                value={summary.attention.unresolvedErrors}
                tone={summary.attention.unresolvedErrors > 0 ? 'danger' : 'success'}
                icon={<AlertTriangle size={16} />}
                href="/admin/globals/system-health?tab=errors"
              />
              <StatCard
                label="Failed cron runs (24h)"
                value={summary.attention.failedCronRuns24h}
                tone={summary.attention.failedCronRuns24h > 0 ? 'warning' : 'success'}
                href="/admin/globals/system-health?tab=cron"
              />
              <StatCard
                label="Overdue tasks (all boards)"
                value={summary.attention.overdueTasks}
                tone={summary.attention.overdueTasks > 0 ? 'warning' : 'success'}
                icon={<ClipboardList size={16} />}
                href="/admin/collections/tasks"
              />
            </div>
          )}

          <div className="dash__grid">
            <SectionCard title="My tasks" description="Assigned to you and not complete" flush>
              {summary.tasks.mine.length === 0 ? (
                <EmptyState compact title="Nothing assigned to you" icon={<ClipboardList size={18} />} />
              ) : (
                <ul className="dash__list">
                  {summary.tasks.mine.map((t) => <TaskRow key={t.id} task={t} showDepartment />)}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              title="Coming up"
              description={`Matches and org events in the next ${summary.upcoming.windowDays} days`}
              actions={<Link href="/admin/calendar" className="dash__link">Calendar <ArrowRight size={12} aria-hidden /></Link>}
              flush
            >
              {upcoming.length === 0 ? (
                <EmptyState compact title="Nothing scheduled" icon={<CalendarDays size={18} />} />
              ) : (
                <ul className="dash__list">
                  {upcoming.map((item) => (
                    <li key={`${item.kind}-${item.id}`} className="dash__row">
                      <Link
                        href={item.kind === 'match' ? `/admin/collections/matches/${item.id}` : `/admin/edit-event?id=${item.id}`}
                        className="dash__row-main"
                      >
                        <span className="dash__row-title">{item.title}</span>
                        <span className="dash__row-meta">
                          <Badge size="sm" tone={item.kind === 'match' ? 'info' : 'neutral'} uppercase>{item.kind}</Badge>
                          <span>{item.subtitle}</span>
                          <span className="dash__when">{formatDateTime(item.date)}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            {summary.tasks.requests.length > 0 && (
              <SectionCard title="Requests for your departments" description="New requests waiting to be picked up" flush>
                <ul className="dash__list">
                  {summary.tasks.requests.map((t) => <TaskRow key={t.id} task={t} showDepartment />)}
                </ul>
              </SectionCard>
            )}

            {summary.recentScrims && (
              <SectionCard
                title="Recent scrims"
                actions={<Link href="/admin/scrims" className="dash__link">All scrims <ArrowRight size={12} aria-hidden /></Link>}
                flush
              >
                {summary.recentScrims.length === 0 ? (
                  <EmptyState compact title="No scrims uploaded yet" icon={<Swords size={18} />} action={<Link href="/admin/scrim-upload" className="ps-btn ps-btn-primary">Upload a scrim</Link>} />
                ) : (
                  <ul className="dash__list">
                    {summary.recentScrims.map((s) => (
                      <li key={s.id} className="dash__row">
                        <Link href={s.firstMapDataId ? `/admin/scrim-map?mapId=${s.firstMapDataId}` : `/admin/scrim?scrimId=${s.id}`} className="dash__row-main">
                          <span className="dash__row-title">{s.name}</span>
                          <span className="dash__row-meta">
                            <span>{s.mapCount} map{s.mapCount === 1 ? '' : 's'}</span>
                            <span className="dash__when">{formatRelative(s.date)}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            )}
          </div>

          <SectionCard title="Your areas" className="dash__areas-card">
            {areas.length === 0 ? <EmptyState compact title="No areas yet" icon={<Inbox size={18} />} /> : <AreasGrid areas={areas} />}
          </SectionCard>
        </>
      )}
    </div>
  )
}

export default BeforeDashboard
