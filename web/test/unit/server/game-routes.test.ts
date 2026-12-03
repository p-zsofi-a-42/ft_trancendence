import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asUser, installNitroGlobals, loadRoute, makeEvent, mocks, resetMocks } from './harness'

const callGameService = vi.fn()

beforeAll(() => {
  installNitroGlobals()
  vi.stubGlobal('callGameService', callGameService)
})

beforeEach(() => {
  resetMocks()
  callGameService.mockReset()
})

const routes = [
  'game/[code]/index.get.ts',
  'game/[code]/companies.get.ts',
  'game/[code]/round.get.ts',
  'game/[code]/results.get.ts',
  'game/[code]/players.get.ts',
]

describe.each(routes)('%s', (route) => {
  it('needs a login: a game code alone does not give access', async () => {
    await expect((await loadRoute(route))(makeEvent({ params: { code: 'ABC123' } }))).rejects.toMatchObject({ statusCode: 401 })
    expect(callGameService).not.toHaveBeenCalled()
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })
})

describe('game/[code]/players.get.ts', () => {
  it('returns only id and name of each player, never the credentials the user service might include', async () => {
    callGameService.mockResolvedValue([{ id: 1, userId: 7, name: 'ACME' }])
    mocks.callUserService.mockResolvedValue([
      { id: 7, name: 'alice', email: 'a@b.c', passwordHash: 'hash', totpSecret: 'SECRET' },
    ])
    const players = await (await loadRoute('game/[code]/players.get.ts'))(
      makeEvent({ user: asUser({ id: '7' }), params: { code: 'ABC123' } }),
    ) as Array<{ user: Record<string, unknown> }>

    expect(players[0]!.user).toEqual({ id: 7, name: 'alice' })
    expect(JSON.stringify(players)).not.toMatch(/hash|SECRET|a@b\.c/)
  })

  it('calls both services on behalf of the logged-in user', async () => {
    callGameService.mockResolvedValue([{ id: 1, userId: 7, name: 'ACME' }])
    mocks.callUserService.mockResolvedValue([{ id: 7, name: 'alice' }])
    await (await loadRoute('game/[code]/players.get.ts'))(makeEvent({ user: asUser({ id: '7' }), params: { code: 'ABC123' } }))
  
    expect(callGameService).toHaveBeenCalledWith('/api/game/ABC123/companies', { method: 'GET', userId: '7' })
    expect(mocks.callUserService).toHaveBeenCalledWith('/users/players', {
      method: 'POST', userId: '7', body: { userIds: [7] },
    })
  })
  
  it('answers 502 when the user service does not return a player', async () => {
    callGameService.mockResolvedValue([{ id: 1, userId: 7, name: 'ACME' }])
    mocks.callUserService.mockResolvedValue([])
    await expect(
      (await loadRoute('game/[code]/players.get.ts'))(makeEvent({ user: asUser({ id: '7' }), params: { code: 'ABC123' } })),
    ).rejects.toMatchObject({ statusCode: 502 })
  })
})

describe('game/[code]/results.get.ts', () => {
  it('names the players with the id and name the user service returns', async () => {
    callGameService.mockResolvedValue({ companies: [{ id: 1, userId: 7, history: [] }] })
    mocks.callUserService.mockResolvedValue([{ id: 7, name: 'alice' }])
    const results = await (await loadRoute('game/[code]/results.get.ts'))(
      makeEvent({ user: asUser({ id: '7' }), params: { code: 'ABC123' } }),
    ) as { companies: Array<{ player: unknown }> }

    expect(results.companies[0]!.player).toEqual({ id: 7, name: 'alice' })
    expect(mocks.callUserService).toHaveBeenCalledWith('/users/players', expect.objectContaining({ userId: '7' }))
  })
})

describe('game/invite.post.ts', () => {
  it('opens the conversation with the friend by id, then posts the invite in it', async () => {
    mocks.callUserService.mockResolvedValueOnce({ id: '5' }).mockResolvedValueOnce({ id: '9' })
    const result = await (await loadRoute('game/invite.post.ts'))(
      makeEvent({ user: asUser({ id: '7' }), body: { friendId: '8', gameCode: 'ABC123' } }),
    )

    expect(result).toEqual({ success: true })
    expect(mocks.callUserService.mock.calls[0]).toEqual(['/chats', { body: { id: '8' }, userId: '7' }])
    expect(mocks.callUserService.mock.calls[1]).toEqual([
      '/chats/5/messages',
      { body: { body: 'Join my foyer! Use code: ABC123' }, userId: '7' },
    ])
  })
})
