// Discord sorts voice and stage channels separately, even inside one category.
export function channelGroup(type: number) {
  if (type === 4) return 'category'
  if (type === 2 || type === 13) return 'voice'
  if ([0, 5, 15, 16].includes(type)) return 'text'
  return null
}

export function validDiscordName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 100
}
