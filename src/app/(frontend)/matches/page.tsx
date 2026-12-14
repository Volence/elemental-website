import type { Metadata } from 'next'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import React from 'react'
import configPromise from '@payload-config'
import { matchSearch } from '@/utilities/matchSearch'
import { getPayload } from 'payload'
import { MatchesSearchBar } from '@/components/MatchesSearchBar'
import { MatchesHeader } from './components/MatchesHeader'
import { LiveBanner } from './components/LiveBanner'
import { ClientUpcomingMatches } from './components/ClientUpcomingMatches'
import { PastMatches } from './components/PastMatches'
import { NoResults } from './components/NoResults'
import { ParticleBackground } from '@/components/ParticleBackground'
import { ON_BROADCAST_SCHEDULE } from '@/utilities/productionCoverage'

export const dynamic = 'force-dynamic' // Always render dynamically to fetch fresh data

export const metadata: Metadata = {
  title: 'Matches',
  description: 'Live scores, upcoming match schedule, and past results for all ELMT Overwatch teams. Follow our FACEIT league progress across Expert, Advanced, Intermediate, and Open divisions.',
  openGraph: mergeOpenGraph({
    title: 'ELMT Match Schedule & Results - Overwatch Esports',
    description: 'Live scores, upcoming match schedule, and past results for all ELMT Overwatch teams. Follow our FACEIT league progress across Expert, Advanced, Intermediate, and Open divisions.',
  }),
}

const PAST_MATCHES_PER_PAGE = 12

export default async function MatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>
}) {
  const payload = await getPayload({ config: configPromise })

  const params = await searchParams
  const page = Number(params.page)
  let currentPage = Number.isSafeInteger(page) && page > 0 && page <= 1_000_000 ? page : 1
  const searchQuery = typeof params.q === 'string' ? params.q.trim() : ''
  const search = matchSearch(searchQuery)
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000)
  let failed = false

  // Get upcoming matches (not yet completed) - Only show matches marked for schedule
  // A match is "upcoming" or "live" if it hasn't been started more than 2 hours ago
  let upcomingMatches
  try {
    upcomingMatches = await payload.find({
      collection: 'matches',
      where: {
        and: [
          {
            date: {
              greater_than_equal: twoHoursAgo.toISOString(),
            },
          },
          ...ON_BROADCAST_SCHEDULE,
          ...search,
        ],
      },
      sort: 'date',
      limit: 100,
      depth: 2, // Populate team and caster relationships
      overrideAccess: false,
    })
  } catch (error) {
    failed = true
    console.error('Error fetching upcoming matches:', error)
    upcomingMatches = { docs: [], totalDocs: 0, page: 1, totalPages: 0 }
  }

  // Get past matches (completed - started more than 2 hours ago) with pagination
  let pastMatches
  try {
    const loadPage = (page: number) => payload.find({
      collection: 'matches',
      where: {
        and: [
          { or: [{ date: { less_than: twoHoursAgo.toISOString() } }, { status: { equals: 'complete' } }] },
          { status: { not_equals: 'cancelled' } },
          { 'productionWorkflow.includeInSchedule': { equals: true } },
          ...search,
        ],
      },
      sort: ['-date', '-id'],
      limit: PAST_MATCHES_PER_PAGE,
      page,
      depth: 2,
      overrideAccess: false,
    })
    pastMatches = await loadPage(currentPage)
    if (currentPage > 1 && !pastMatches.docs.length) {
      currentPage = 1
      pastMatches = await loadPage(1)
    }
  } catch (error) {
    failed = true
    console.error('Error fetching past matches:', error)
    pastMatches = {
      docs: [],
      totalDocs: 0,
      page: 1,
      totalPages: 0,
      hasNextPage: false,
      hasPrevPage: false,
    }
  }

  const filteredUpcoming = upcomingMatches.docs
  const filteredPast = pastMatches.docs

  // Check for live matches (happening right now - within 2 hours of start time)
  // This matches the getMatchStatus() logic used in MatchCard
  const now = new Date()
  const liveMatches = filteredUpcoming.filter((match) => {
    if (!match.date) return false
    const matchDate = new Date(match.date as string)
    const msSinceStart = now.getTime() - matchDate.getTime()
    const hoursSinceStart = msSinceStart / (1000 * 60 * 60)
    // Consider match live if it started within the last 2 hours (consistent with getMatchStatus)
    // Also exclude if match has a score entered (completed)
    const hasScore = match.score?.elmtScore != null && match.score?.opponentScore != null
    return msSinceStart >= 0 && hoursSinceStart <= 2 && !hasScore
  })

  return (
    <div className="relative pt-8 pb-24 min-h-screen animate-fade-in overflow-hidden">
      {/* Subtle background effects */}
      <ParticleBackground particleCount={25} />
      
      <div className="container max-w-5xl relative z-10">
        {/* Header */}
        <MatchesHeader
          upcomingCount={upcomingMatches.totalDocs}
          pastCount={pastMatches.totalDocs}
        />

        {/* Live Now Banner */}
        <LiveBanner liveCount={liveMatches.length} />

        {/* Search Bar */}
        <MatchesSearchBar initialQuery={searchQuery} />

        {/* Upcoming Matches Section */}
        <ClientUpcomingMatches matches={filteredUpcoming} searchQuery={searchQuery} />

        {/* Show message when search returns no results in either section */}
        {failed && <p role="alert">Some matches couldn’t be loaded. Refresh to try again.</p>}
        {!failed && searchQuery && filteredUpcoming.length === 0 && filteredPast.length === 0 && (
          <NoResults searchQuery={searchQuery} />
        )}

        {/* Past Matches Section */}
        <PastMatches
          matches={filteredPast}
          totalDocs={pastMatches.totalDocs}
          currentPage={currentPage}
          totalPages={pastMatches.totalPages}
          searchQuery={searchQuery}
        />
      </div>
    </div>
  )
}
