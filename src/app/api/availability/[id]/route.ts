import { NextRequest, NextResponse } from 'next/server'
import { getPayload, type Payload } from 'payload'
import configPromise from '@payload-config'

import { calendarId, withCalendarWrite } from '@/lib/availability/calendar-write'
import { calendarDateKeys } from '@/utilities/weeklyCalendars'
import { hasResponded, validSelections, mergeAvailabilityResponse, type AvailabilityResponseRecord } from '@/lib/availability/merge-response'

type AvailabilityResponse = AvailabilityResponseRecord

async function findCalendar(payload: Payload, id: number, depth: number, req?: { transactionID: string | number }) {
  const options = { id, depth, req, disableErrors: true } as const
  const poll = await payload.findByID({ collection: 'discord-polls', ...options })
  if (poll?.scheduleType === 'calendar') return { calendar: poll, collection: 'discord-polls' as const }
  const legacy = await payload.findByID({ collection: 'availability-calendars', ...options })
  return { calendar: legacy, collection: 'availability-calendars' as const }
}

/**
 * GET /api/availability/[id]
 * Returns calendar data + current user's response (from Discord identity cookie)
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const id = calendarId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid calendar ID' }, { status: 400 })

  try {
    const payload = await getPayload({ config: configPromise })

    const { calendar, collection: collectionUsed } = await findCalendar(payload, id, 1)
    if (!calendar) {
      return NextResponse.json({ error: 'Calendar not found' }, { status: 404 })
    }

    // Get current user from discord cookie or payload-token
    const discordIdentity = await getDiscordIdentity(request)

    // Find the user's existing response
    const responses = (calendar.responses as AvailabilityResponse[] | null) || []
    const userResponse = discordIdentity
      ? responses.find((r) => r.discordId === discordIdentity.id)
      : null

    // Get team info for display
    const team = typeof calendar.team === 'object' ? calendar.team : null
    const title = collectionUsed === 'discord-polls' 
      ? (calendar as any).pollName 
      : (calendar as any).title

    return NextResponse.json({
      id: calendar.id,
      title,
      status: calendar.status,
      dateRange: calendar.dateRange,
      timeSlots: calendar.timeSlots,
      timezone: calendar.timezone,
      responseCount: responses.filter(hasResponded).length,
      team: team ? { id: team.id, name: (team as any).name, region: (team as any).region } : null,
      userResponse: userResponse || null,
      discordUser: discordIdentity,
    })
  } catch (err) {
    console.error('[Availability API] GET error:', err)
    return NextResponse.json({ error: 'Failed to fetch calendar' }, { status: 500 })
  }
}

/**
 * PATCH /api/availability/[id]
 * Saves/updates the user's availability response
 * 
 * Body: { selections: Record<date, Record<slot, status>>, notes?: string }
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const id = calendarId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid calendar ID' }, { status: 400 })

  // Require Discord identity
  const discordIdentity = await getDiscordIdentity(request)
  if (!discordIdentity) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => null)
    const { selections, notes } = body || {}
    if (notes != null && (typeof notes !== 'string' || notes.length > 500)) {
      return NextResponse.json({ error: 'Notes must be at most 500 characters' }, { status: 400 })
    }

    const payload = await getPayload({ config: configPromise })
    return await withCalendarWrite(payload, id, async req => {
      const { calendar, collection } = await findCalendar(payload, id, 0, req)
      if (!calendar) return NextResponse.json({ error: 'Calendar not found' }, { status: 404 })
      if (calendar.status !== 'active' && calendar.status !== 'open') {
        return NextResponse.json({ error: 'Calendar is closed' }, { status: 409 })
      }

      const dates = calendarDateKeys(calendar.dateRange?.start || '', calendar.dateRange?.end || '')
      const slots = Array.isArray(calendar.timeSlots)
        ? calendar.timeSlots.filter((s): s is { startTime: string } => !!s && typeof s === 'object' && 'startTime' in s && typeof s.startTime === 'string')
        : []
      if (!validSelections(selections, dates, slots)) {
        return NextResponse.json({ error: 'Invalid availability for this week. Refresh to check the current slots.' }, { status: 400 })
      }

      const responses = [...((calendar.responses as AvailabilityResponse[] | null) || [])]
      const index = responses.findIndex(r => r.discordId === discordIdentity.id)
      const response = mergeAvailabilityResponse(responses[index], {
        discordId: discordIdentity.id,
        discordUsername: discordIdentity.global_name || discordIdentity.username,
        discordAvatar: discordIdentity.avatar || undefined,
        respondedAt: new Date().toISOString(),
        selections,
        notes: notes || undefined,
      })
      if (index < 0) responses.push(response)
      else responses[index] = response

      const responseCount = responses.filter(hasResponded).length
      await payload.update({
        collection, id, req,
        data: {
          responses, responseCount,
          ...(collection === 'availability-calendars' && { availabilityChangedAfterSchedule: true }),
        },
      })
      return NextResponse.json({ success: true, responseCount })
    }, { legacy: true })
  } catch (err) {
    console.error('[Availability API] PATCH error:', err)
    return NextResponse.json({ error: 'Failed to save response' }, { status: 500 })
  }
}

async function getDiscordIdentity(request: NextRequest): Promise<{ id: string; username: string; global_name?: string; avatar?: string } | null> {
  const token = request.cookies.get('payload-token')?.value
  if (!token) return null
  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${token}` }) })
    const u = user as any
    if (!u?.discordId) return null
    return { id: u.discordId, username: u.discordUsername || u.name, global_name: u.name, avatar: u.discordAvatar || undefined }
  } catch {
    return null
  }
}
