import type { Where } from 'payload'

export const matchRegionOptions = [
  { label: 'North America', value: 'NA' },
  { label: 'EMEA', value: 'EMEA' },
  { label: 'South America', value: 'SA' },
  { label: 'Oceania', value: 'OCE' },
  { label: 'Southeast Asia', value: 'SEA' },
  { label: 'Asia-Pacific', value: 'APAC' },
  { label: 'China', value: 'China' },
]

export const matchLeagueOptions = [
  { label: 'Masters', value: 'Masters' },
  { label: 'Expert', value: 'Expert' },
  { label: 'Advanced', value: 'Advanced' },
  { label: 'Intermediate', value: 'Intermediate' },
  { label: 'Open', value: 'Open' },
  // NOTE: 'Other' option requires migration - add back after migration
]

// Payload stores select values as Postgres enums, so only use known values for those filters.
export function matchSearch(query: string): Where[] {
  if (!query) return []
  const needle = query.toLowerCase()
  const text = ['title', 'opponent', 'team.name', 'team1Internal.name', 'team2Internal.name', 'team1External', 'team2External', 'season']
  const or: Where[] = text.map(field => ({ [field]: { contains: query } }))
  for (const [field, options] of Object.entries({ region: matchRegionOptions, league: matchLeagueOptions })) {
    const values = options.filter(({ label, value }) =>
      label.toLowerCase().includes(needle) || value.toLowerCase().includes(needle),
    ).map(option => option.value)
    if (values.length) or.push({ [field]: { in: values } })
  }
  return [{ or }]
}
