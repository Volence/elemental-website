import { calendarId, withCalendarWrite } from '@/lib/availability/calendar-write'
import { availabilityRevision, calendarForViewer, hasResponded } from '@/lib/availability/merge-response'
import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { resolveAccessForUser, canManageTeam } from '@/access'
import { nowInTimezone } from '@/utilities/socialMediaDigest'
import { calendarDateKeys, dateFromKey, nextWeekBounds, weekBounds } from '@/utilities/weeklyCalendars'
import { authError } from '@/utilities/apiAuth'

async function getDiscordIdentity(request: NextRequest, payload: any) {
  const payloadToken = request.cookies.get('payload-token')?.value
  if (!payloadToken) return null
  try {
    const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${payloadToken}` }) })
    if (!user) return null
    const access = await resolveAccessForUser(payload, user as any)
    if (!access) return null
    const isSiteAdmin = access.canManagePeople
    if ((user as any).discordId) {
      return {
        id: (user as any).discordId as string,
        username: (user as any).name || (user as any).email,
        avatar: null,
        isSiteAdmin,
        access,
      }
    }
    if (isSiteAdmin) {
      return {
        id: `payload-${(user as any).id}`,
        username: (user as any).name || (user as any).email,
        avatar: null,
        isSiteAdmin,
        access,
      }
    }
  } catch {}
  return null
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ 'team-slug': string }> }
) {
  const { 'team-slug': teamSlug } = await params

  try {
    const payload = await getPayload({ config: configPromise })

    const teamResult = await payload.find({
      collection: 'teams',
      where: {
        and: [
          { slug: { equals: teamSlug } },
          { active: { equals: true } },
        ],
      },
      limit: 1,
      depth: 2,
      overrideAccess: true,
    })

    if (teamResult.docs.length === 0) {
      return NextResponse.json({ error: 'Team not found' }, { status: 404 })
    }

    const team = teamResult.docs[0] as any

    // Find active calendar scoped to current week
    const local = nowInTimezone(team.scheduleTimezone || 'America/New_York')
    const { monday, mondayStr: monStr, sundayStr: sunStr } = weekBounds(dateFromKey(local.dateKey))

    const calendarResult = await payload.find({
      collection: 'discord-polls' as any,
      where: {
        and: [
          { team: { equals: team.id } },
          { scheduleType: { equals: 'calendar' } },
          { status: { equals: 'active' } },
          { 'dateRange.start': { less_than_equal: sunStr } },
          { 'dateRange.end': { greater_than_equal: monStr } },
        ],
      },
      limit: 1,
      sort: '-createdAt',
      depth: 0,
      overrideAccess: true,
    })

    const activeCalendar = calendarResult.docs[0] || null

    const { mondayStr: nextMonStr, sundayStr: nextSunStr } = nextWeekBounds(monday)

    const nextWeekResult = await payload.find({
      collection: 'discord-polls' as any,
      where: {
        and: [
          { team: { equals: team.id } },
          { scheduleType: { equals: 'calendar' } },
          { status: { equals: 'active' } },
          { 'dateRange.start': { less_than_equal: nextSunStr } },
          { 'dateRange.end': { greater_than_equal: nextMonStr } },
        ],
      },
      limit: 1,
      sort: '-createdAt',
      depth: 0,
      overrideAccess: true,
    })

    const nextWeekCalendar = nextWeekResult.docs[0] || null

    const recentResult = await payload.find({
      collection: 'discord-polls' as any,
      where: {
        and: [
          { team: { equals: team.id } },
          { 'dateRange.start': { exists: true } },
        ],
      },
      limit: 52,
      sort: '-createdAt',
      depth: 0,
      overrideAccess: true,
    })

    const today = local.dateKey
    const absenceResult = await payload.find({
      collection: 'absences',
      where: {
        and: [
          { team: { equals: team.id } },
          { endDate: { greater_than_equal: today } },
        ],
      },
      limit: 100,
      depth: 1,
      sort: 'startDate',
    })

    const discordUser = await getDiscordIdentity(request, payload)
    let isManager = false
    let isOnRoster = false
    let playerId: string | undefined

    if (discordUser) {
      const roster = team.roster || []
      const subs = team.subs || []
      const allRosterMembers = [...roster, ...subs]

      for (const entry of allRosterMembers) {
        const person = typeof entry.person === 'object' ? entry.person : null
        if (person && person.discordId === discordUser.id) {
          isOnRoster = true
          playerId = String(person.id)
          break
        }
      }

      isManager = discordUser.access.canManagePeople || canManageTeam(discordUser.access, team.id)
    }

    const roster = (team.roster || []).map((entry: any) => ({
      person: typeof entry.person === 'object' ? {
        id: entry.person.id,
        name: entry.person.name,
        discordId: entry.person.discordId,
        discordAvatar: entry.person.discordAvatar,
      } : null,
      role: entry.role,
      lastScheduleRole: entry.lastScheduleRole,
    })).filter((e: any) => e.person)

    const subsData = (team.subs || []).map((entry: any) => ({
      person: typeof entry.person === 'object' ? {
        id: entry.person.id,
        name: entry.person.name,
        discordId: entry.person.discordId,
        discordAvatar: entry.person.discordAvatar,
      } : null,
      role: entry.role,
      lastScheduleRole: entry.lastScheduleRole,
    })).filter((e: any) => e.person)

    return NextResponse.json({
      team: {
        id: team.id,
        name: team.name,
        slug: team.slug,
        roster,
        subs: subsData,
        scheduleBlocks: team.scheduleBlocks || [],
        scheduleTimezone: team.scheduleTimezone || 'America/New_York',
        rolePreset: team.rolePreset || 'specific',
        customRoles: team.customRoles,
        discordThreads: team.discordThreads || {},
      },
      activeCalendar: calendarForViewer(activeCalendar, isManager, discordUser?.id),
      nextWeekCalendar: calendarForViewer(nextWeekCalendar, isManager, discordUser?.id),
      recentSchedules: recentResult.docs.map(doc => calendarForViewer(doc, isManager, discordUser?.id)),
      absences: absenceResult.docs,
      authState: {
        isAuthenticated: !!discordUser,
        discordUser: discordUser ? {
          id: discordUser.id,
          username: discordUser.username,
          avatar: discordUser.avatar,
        } : undefined,
        isManager,
        canReadOpponents: !!discordUser && discordUser.access.departments.scouting !== 'none',
        isOnRoster,
        playerId,
      },
    })
  } catch (err) {
    console.error('[Schedule API] GET error:', err)
    return NextResponse.json({ error: 'Failed to fetch schedule data' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ 'team-slug': string }> }
) {
  const { 'team-slug': teamSlug } = await params

  try {
    const payload = await getPayload({ config: configPromise })
    const body = await request.json()

    const discordUser = await getDiscordIdentity(request, payload)
    if (!discordUser) {
      return authError(401, 'Not authenticated')
    }

    const teamResult = await payload.find({
      collection: 'teams',
      where: { slug: { equals: teamSlug } },
      limit: 1,
      depth: 2,
      overrideAccess: true,
    })

    const team = teamResult.docs[0] as any
    if (!team) {
      return NextResponse.json({ error: 'Team not found' }, { status: 404 })
    }

    const isManagerUser = discordUser.access.canManagePeople || canManageTeam(discordUser.access, team.id)

    const { action, discordId, scheduleRole, scheduleStatus, schedule } = body
    if (action === 'saveSchedule') {
      if (!isManagerUser) return authError(403, 'Only managers can save schedules')
      if (!body.calendarId || !Array.isArray(schedule?.days) || !schedule.days.length) {
        return NextResponse.json({ error: 'Missing calendar or schedule days' }, { status: 400 })
      }
    } else if (action === 'updateRole') {
      if (discordUser.id !== discordId && !isManagerUser) return authError(403, 'Not authorized')
      if (scheduleStatus !== undefined && !isManagerUser) return authError(403, 'Only managers can set player status')
      if (typeof discordId !== 'string' || !discordId || (scheduleRole === undefined && scheduleStatus === undefined) ||
        (scheduleRole !== undefined && typeof scheduleRole !== 'string') ||
        (scheduleStatus !== undefined && !['main', 'tryout', 'sub', ''].includes(scheduleStatus))) {
        return NextResponse.json({ error: 'Invalid role or player status' }, { status: 400 })
      }
    } else {
      return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }

    let id = calendarId(body.calendarId)
    if (body.calendarId == null && action === 'updateRole') {
      const local = nowInTimezone(team.scheduleTimezone || 'America/New_York')
      const { mondayStr: monStr, sundayStr: sunStr } = weekBounds(dateFromKey(local.dateKey))

      const calendarResult = await payload.find({
        collection: 'discord-polls' as any,
        where: {
          and: [
            { team: { equals: team.id } },
            { scheduleType: { equals: 'calendar' } },
            { status: { equals: 'active' } },
            { 'dateRange.start': { less_than_equal: sunStr } },
            { 'dateRange.end': { greater_than_equal: monStr } },
          ],
        },
        limit: 1,
        sort: '-createdAt',
        depth: 0,
        overrideAccess: true,
      })
      id = calendarResult.docs[0]?.id ?? null
    }
    if (!id) return NextResponse.json({ error: 'Invalid calendar' }, { status: 400 })

    return await withCalendarWrite(payload, id, async req => {
      const calendar = await payload.findByID({
        collection: 'discord-polls', id, depth: 0, disableErrors: true, req,
      })
      if (!calendar || calendar.team !== team.id || calendar.scheduleType !== 'calendar') {
        return NextResponse.json({ error: 'Calendar does not belong to this team' }, { status: 404 })
      }
      if (calendar.status !== 'active') {
        return NextResponse.json({ error: 'This calendar is no longer active.' }, { status: 409 })
      }

      const responses = (calendar.responses || []) as any[]
      if (action === 'saveSchedule') {
        const previous = calendar.schedule as { lastUpdated?: string } | null
        if (body.expectedLastUpdated !== undefined && body.expectedLastUpdated !== (previous?.lastUpdated ?? null)) {
          return NextResponse.json({ error: 'Another editor saved this lineup. Reload to review their changes before editing again.' }, { status: 409 })
        }
        if (body.expectedAvailability !== undefined && body.expectedAvailability !== availabilityRevision(responses)) {
          return NextResponse.json({
            availabilityChanged: true,
            error: 'Player availability or roles changed. Review the latest responses in Availability, then save again. Your edits are still here.',
          }, { status: 409 })
        }
        const dates = calendarDateKeys(calendar.dateRange?.start || '', calendar.dateRange?.end || '')
        if (schedule.days.some((day: any) => !day?.date || !Array.isArray(day.blocks) ||
          (day.isoDate && !dates.includes(day.isoDate)))) {
          return NextResponse.json({ error: 'Check the lineup dates and blocks for this week.' }, { status: 400 })
        }
        const responseSnapshot = Object.fromEntries(responses.filter(hasResponded).map(r => [r.discordId, r.selections || {}]))
        const lastUpdated = new Date().toISOString()
        await payload.update({
          collection: 'discord-polls', id, req,
          data: { schedule: { days: schedule.days, lastUpdated, responseSnapshot } },
        })
        return NextResponse.json({ success: true, lastUpdated })
      }

      const responseIdx = responses.findIndex((r: any) => r.discordId === discordId)
      if (responseIdx === -1) {
        responses.push({ discordId, scheduleRole, scheduleStatus, selections: {} })
      } else {
        if (scheduleRole !== undefined) responses[responseIdx].scheduleRole = scheduleRole || undefined
        if (scheduleStatus !== undefined) responses[responseIdx].scheduleStatus = scheduleStatus || undefined
      }

      await payload.update({
        collection: 'discord-polls' as any,
        id: calendar.id,
        data: { responses, responseCount: responses.filter(hasResponded).length },
        req,
        overrideAccess: true,
      })

      // Carry the chosen role forward: remember it per-team on the player's
      // roster/subs entry so future weeks default to it. Only persist a real
      // (non-empty) selection; clearing a week keeps the remembered default.
      if (typeof scheduleRole === 'string' && scheduleRole) {
        const currentTeam = await payload.findByID({ collection: 'teams', id: team.id, depth: 1, req })
        let touched = false
        const applyTo = (entries?: any[] | null) => {
          for (const entry of entries || []) {
            const personDiscordId =
              typeof entry.person === 'object' ? entry.person?.discordId : undefined
            if (personDiscordId === discordId && entry.lastScheduleRole !== scheduleRole) {
              entry.lastScheduleRole = scheduleRole
              touched = true
            }
          }
        }
        applyTo(currentTeam.roster)
        applyTo(currentTeam.subs)

        if (touched) {
          await payload.update({
            collection: 'teams',
            req,
            id: team.id,
            data: { roster: currentTeam.roster, subs: currentTeam.subs },
            overrideAccess: true,
          })
        }
      }

      return NextResponse.json({ success: true })
    }, { rememberRoleForTeam: action === 'updateRole' && scheduleRole ? team.id : undefined })
  } catch (err) {
    console.error('[Schedule API] PATCH error:', err)
    return NextResponse.json({ error: 'Failed to update' }, { status: 500 })
  }
}
