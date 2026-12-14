export type Choice = { name: string; value: string }
let cache: { choices: Choice[]; until: number } | undefined
let loading: Promise<Choice[]> | undefined

export function invalidateTeamChoices() {
  cache = undefined
  loading = undefined
}

export async function teamChoices(load: () => Promise<Choice[]>): Promise<Choice[]> {
  if (cache && cache.until > Date.now()) return cache.choices
  if (loading) return loading
  const query = load()
  loading = query
  try {
    const choices = await query
    if (loading === query) cache = { choices, until: Date.now() + 60_000 }
    return choices
  } finally {
    if (loading === query) loading = undefined
  }
}
