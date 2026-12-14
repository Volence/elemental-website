import { dateFromKey, toDateKey } from '@/utilities/weeklyCalendars'
import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && toDateKey(dateFromKey(value)) === value
}

async function getDiscordIdentity(request: NextRequest) {
  const payloadToken = request.cookies.get('payload-token')?.value
  if (!payloadToken) return null
  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${payloadToken}` }) })
    if (user && (user as any).discordId) {
      return {
        id: (user as any).discordId,
        username: (user as any).name || (user as any).email,
        avatar: null,
      }
    }
  } catch {}
  return null
}

export async function GET(request: NextRequest) {
  const teamId = request.nextUrl.searchParams.get('teamId')
  if (!teamId) {
    return NextResponse.json({ error: 'teamId required' }, { status: 400 })
  }

  try {
    const payload = await getPayload({ config: configPromise })
    const today = new Date().toISOString().split('T')[0]

    const start = request.nextUrl.searchParams.get('start')
    const end = request.nextUrl.searchParams.get('end')
    if ((start || end) && (!validDate(start) || !validDate(end) || start > end)) {
      return NextResponse.json({ error: 'Invalid date range' }, { status: 400 })
    }
    if (start && end) {
      // Editors only need the days to exclude, including earlier days this week.
      const result = await payload.find({
        collection: 'absences',
        where: { and: [
          { team: { equals: Number(teamId) } },
          { type: { equals: 'absence' } },
          { startDate: { less_than_equal: end } },
          { endDate: { greater_than_equal: start } },
        ] },
        depth: 0, pagination: false,
        select: { type: true, discordId: true, startDate: true, endDate: true },
      })
      return NextResponse.json({ absences: result.docs })
    }
    const result = await payload.find({
      collection: 'absences',
      where: {
        and: [
          { team: { equals: parseInt(teamId) } },
          { endDate: { greater_than_equal: today } },
        ],
      },
      limit: 100,
      depth: 1,
      sort: 'startDate',
    })

    return NextResponse.json({ absences: result.docs })
  } catch (err) {
    console.error('[Absences API] GET error:', err)
    return NextResponse.json({ error: 'Failed to fetch absences' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const discordUser = await getDiscordIdentity(request)
  if (!discordUser) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const { teamId, type, startDate, endDate, reason, selections } = body

    if (!teamId || !startDate || !endDate) {
      return NextResponse.json({ error: 'teamId, startDate, and endDate are required' }, { status: 400 })
    }

    const payload = await getPayload({ config: configPromise })

    if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
      return NextResponse.json({ error: 'Choose a valid start and end date.' }, { status: 400 })
    }
    const people = await payload.find({
      collection: 'people',
      where: { discordId: { equals: discordUser.id } },
      limit: 1,
    })

    if (people.docs.length === 0) {
      return NextResponse.json({ error: 'Player not found' }, { status: 404 })
    }

    const absence = await payload.create({
      collection: 'absences',
      data: {
        person: people.docs[0].id,
        team: parseInt(teamId),
        type: type || 'absence',
        startDate,
        endDate,
        reason: reason || undefined,
        selections: type === 'pre-availability' ? selections : undefined,
        discordId: discordUser.id,
      },
    })

    return NextResponse.json({ absence })
  } catch (err) {
    console.error('[Absences API] POST error:', err)
    return NextResponse.json({ error: 'Failed to create absence' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const discordUser = await getDiscordIdentity(request)
  if (!discordUser) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const absenceId = request.nextUrl.searchParams.get('id')
  if (!absenceId) {
    return NextResponse.json({ error: 'id required' }, { status: 400 })
  }

  try {
    const payload = await getPayload({ config: configPromise })

    const absence = await payload.findByID({
      collection: 'absences',
      id: parseInt(absenceId),
    })

    if (!absence || (absence as any).discordId !== discordUser.id) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    await payload.delete({
      collection: 'absences',
      id: parseInt(absenceId),
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[Absences API] DELETE error:', err)
    return NextResponse.json({ error: 'Failed to delete absence' }, { status: 500 })
  }
}
