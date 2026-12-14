import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TeamHero } from '@/app/(frontend)/teams/[slug]/components/TeamHero'
import { buildSchedulePosts, formatStreamAnnouncement } from '@/utilities/productionSchedulePost'

vi.mock('@/components/TeamLogo', () => ({ TeamLogo: () => null }))

describe('ELMT team names', () => {
  it.each([['ELMT', 'ELMT'], ['Inferno', 'ELMT Inferno'], ['ELMT Lunar', 'ELMT Lunar']])(
    'uses the org name once for %s on the team page and in Discord', (name, expected) => {
      const html = renderToStaticMarkup(<TeamHero name={name} logo="" gradientClass="" />)
      expect(html).toContain('>' + expected + '</h1>')
      const match = {
        id: 1, team: { name }, opponent: 'Inks', date: '2026-12-15T07:00:00Z',
        productionWorkflow: { includeInSchedule: true },
      }
      const posts = buildSchedulePosts([match], { mentionStyle: 'discord' })
      for (const text of [...posts.staff, ...posts.public, formatStreamAnnouncement(match, 'stream', null)]) {
        expect(text).toContain(expected + ' vs')
        expect(text).not.toContain('ELMT ELMT')
      }
    },
  )
})
