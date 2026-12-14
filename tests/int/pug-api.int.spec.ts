import { describe, it, expect } from 'vitest'

const BASE = 'http://localhost:3000'
const h = { 'Content-Type': 'application/json' }

const PUG_PROTECTED_ROUTES = [
  { method: 'POST', path: '/api/pug/register' },
  { method: 'POST', path: '/api/pug/invite/register' },
  { method: 'POST', path: '/api/pug/lobby' },
  { method: 'POST', path: '/api/pug/lobby/1/queue' },
  { method: 'DELETE', path: '/api/pug/lobby/1/queue' },
  { method: 'POST', path: '/api/pug/lobby/1/draft/pick', status: 403 },
  { method: 'POST', path: '/api/pug/lobby/1/map-vote', status: 403 },
  { method: 'POST', path: '/api/pug/lobby/1/ban', status: 403 },
  { method: 'POST', path: '/api/pug/lobby/1/report' },
  { method: 'POST', path: '/api/pug/lobby/1/confirm' },
]

describe('PUG API — auth gating', () => {
  for (const route of PUG_PROTECTED_ROUTES) {
    const expectedStatus = route.status ?? 401
    it(`${route.method} ${route.path} — returns ${expectedStatus} without auth`, async () => {
      const res = await fetch(`${BASE}${route.path}`, {
        method: route.method,
        headers: h,
        ...(route.method === 'POST' ? { body: JSON.stringify({}) } : {}),
      })
      expect(res.status).toBe(expectedStatus)
      if (expectedStatus === 403) expect(await res.json()).toMatchObject({ error: 'Authentication required' })
    })
  }
})

describe('PUG API — public leaderboard', () => {
  it('GET /api/pug/leaderboard — returns 401 without auth', async () => {
    const res = await fetch(`${BASE}/api/pug/leaderboard`)
    expect(res.status).toBe(401)
  })
})

describe('Public lobby browsing', () => {
  it('lists active lobbies without a session', async () => {
    const res = await fetch(`${BASE}/api/pug/lobby`)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ lobbies: expect.any(Array) })
  })

  it('reports missing lobbies to guests', async () => {
    const res = await fetch(`${BASE}/api/pug/lobby/-1`)
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: 'Lobby not found' })
  })
})
