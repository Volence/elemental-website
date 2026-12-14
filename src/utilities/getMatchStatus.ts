/**
 * Calculate the display status of a match based on its date and manual status
 * @param matchDate - The scheduled date/time of the match
 * @param manualStatus - The manual status ('scheduled', 'complete' or 'cancelled')
 * @returns The display status ('upcoming', 'live', 'completed', or 'cancelled')
 */
export function getMatchStatus(
  matchDate: string | Date,
  manualStatus: 'scheduled' | 'complete' | 'cancelled',
): 'upcoming' | 'live' | 'completed' | 'cancelled' {
  if (manualStatus === 'cancelled') return 'cancelled'
  if (manualStatus === 'complete') return 'completed'

  const elapsed = Date.now() - new Date(matchDate).getTime()
  if (elapsed > 2 * 60 * 60 * 1000) return 'completed'
  return elapsed >= 0 ? 'live' : 'upcoming'
}
