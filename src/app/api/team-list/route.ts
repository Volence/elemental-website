/**
 * GET /api/team-list
 * Returns a list of teams for use in dropdowns (e.g., scrim upload team selector).
 * Only returns id and name - lightweight for client consumption.
 */

import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import { resolveAccessForUser } from '@/access'
import configPromise from '@payload-config'

export async function GET(request: Request) {
  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: request.headers })

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const access = await resolveAccessForUser(payload, user)
    if (!access || (!access.canManagePeople && access.teamIds.size === 0)) {
      return NextResponse.json({ teams: [] })
    }
    const teams = await payload.find({
      collection: 'teams',
      where: access.canManagePeople ? undefined : { id: { in: [...access.teamIds] } },
      select: { name: true },
      pagination: false,
      sort: 'name',
      depth: 0,
    })

    const simplified = teams.docs.map((team) => ({
      id: team.id,
      name: team.name,
    }))

    return NextResponse.json({ teams: simplified })
  } catch (error) {
    console.error('Teams API error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch teams' },
      { status: 500 },
    )
  }
}
