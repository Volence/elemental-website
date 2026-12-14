import type { Payload, PayloadRequest } from 'payload'
import type { FaceitLeague, FaceitSeason } from '@/payload-types'
import { relId } from './productionCoverage'

// Both team edits and syncs must select the same season, even after switching back to a league.
export async function selectFaceitSeason(
  payload: Payload,
  req: Partial<PayloadRequest>,
  team: number,
  faceitTeamId: string,
  league: FaceitLeague,
  stats: Pick<FaceitSeason, 'standings' | 'lastSynced'> = {},
) {
  if (league.isActive === false) throw new Error('Select an active FACEIT league')
  const { docs } = await payload.find({
    collection: 'faceit-seasons',
    req,
    depth: 0,
    pagination: false,
    where: {
      and: [
        { team: { equals: team } },
        { or: [{ faceitLeague: { equals: league.id } }, { isActive: { equals: true } }] },
      ],
    },
  })
  const candidates = docs.filter((s) => relId(s.faceitLeague) === league.id)
  if (candidates.length > 1) throw new Error('Multiple seasons found for this team and league')
  const selected = candidates[0]
  if (selected?.archivedAt) throw new Error('This FACEIT season is already archived')
  for (const season of docs) {
    if (season.isActive && season.id !== selected?.id) {
      await payload.update({
        collection: 'faceit-seasons',
        id: season.id,
        data: { isActive: false },
        req,
        depth: 0,
      })
    }
  }
  const data = {
    team,
    faceitTeamId,
    faceitLeague: league.id,
    seasonName: league.name,
    isActive: true,
    division: league.division,
    region: league.region,
    conference: league.conference || '',
    championshipId: league.championshipId,
    leagueId: league.leagueId,
    seasonId: league.seasonId,
    stageId: league.stageId,
    dataSource: 'faceit' as const,
    ...stats,
  }
  if (!selected) return payload.create({ collection: 'faceit-seasons', data, req, depth: 0 })
  return payload.update({
    collection: 'faceit-seasons',
    id: selected.id,
    data,
    req,
    depth: 0,
    context: { skipFaceitCard: true },
  })
}
