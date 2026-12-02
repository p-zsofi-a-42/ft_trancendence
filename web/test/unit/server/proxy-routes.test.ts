import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asUser, installNitroGlobals, lastServiceCall, loadRoute, makeEvent, mocks, resetMocks } from './harness'
import type { FakeEventInit } from './harness'

// These routes only check the session and forward the request to the user service.

interface ProxyCase {
  route: string
  input?: FakeEventInit
  path: string
  method?: string
  body?: unknown
  // The route sends the user id as a number
  numericUserId?: boolean
}

const cases: ProxyCase[] = [
  { route: 'friends/index.get.ts', path: '/friends', method: 'GET' },
  { route: 'friends/add.post.ts', input: { body: { id: '2' } }, path: '/friends/add', body: { id: '2' } },
  { route: 'friends/accept.post.ts', input: { body: { id: '2' } }, path: '/friends/accept', body: { id: '2' } },
  { route: 'friends/decline.post.ts', input: { body: { id: '2' } }, path: '/friends/decline', body: { id: '2' } },
  { route: 'friends/remove.post.ts', input: { body: { id: '2' } }, path: '/friends/remove', body: { id: '2' } },
  { route: 'social/activity.get.ts', path: '/social/activity', method: 'GET' },
  { route: 'social/seen.post.ts', path: '/social/seen' },
  { route: 'blocks/index.get.ts', path: '/blocks', method: 'GET' },
  { route: 'blocks/block.post.ts', input: { body: { id: '2' } }, path: '/blocks/block', body: { id: '2' } },
  { route: 'blocks/unblock.post.ts', input: { body: { id: '2' } }, path: '/blocks/unblock', body: { id: '2' } },
  { route: 'chats/index.get.ts', path: '/chats', method: 'GET' },
  { route: 'chats/all.get.ts', path: '/chats/all', method: 'GET' },
  { route: 'chats/index.post.ts', input: { body: { id: '2', extra: 'dropped' } }, path: '/chats', body: { id: '2' } },
  {
    route: 'chats/[id]/messages.post.ts',
    input: { params: { id: '5' }, body: { body: 'hi', client_id: 'c1', sender_id: 'forged' } },
    path: '/chats/5/messages',
    body: { body: 'hi', client_id: 'c1' },
  },
  {
    route: 'chats/[id]/read.post.ts',
    input: { params: { id: '5' }, body: { last_message_id: '9', user_id: 'forged' } },
    path: '/chats/5/read',
    body: { last_message_id: '9' },
  },
  { route: 'auth/profile.get.ts', path: '/users/me', method: 'GET' },
  { route: 'users/[id]/index.get.ts', input: { params: { id: '5' } }, path: '/users/5', method: 'GET' },
  { route: 'auth/search.post.ts', input: { body: { query: 'bo' } }, path: '/users/search', body: { query: 'bo' } },
  { route: 'auth/oauth/accounts.get.ts', path: '/internal/oauth/accounts', method: 'GET' },
  {
    route: 'auth/oauth/unlink.post.ts',
    input: { body: { provider: 'github' } },
    path: '/internal/oauth/unlink',
    body: { provider: 'github' },
    numericUserId: true,
  },
  { route: 'auth/totp/setup.post.ts', input: { body: { password: 'pw', extra: 'dropped' } }, path: '/internal/totp/setup', body: { password: 'pw' }, numericUserId: true },
  {
    route: 'auth/totp/enable.post.ts',
    input: { body: { code: '123456', extra: 'dropped' } },
    path: '/internal/totp/enable',
    body: { code: '123456' },
    numericUserId: true,
  },
  {
    route: 'auth/totp/disable.post.ts',
    input: { body: { password: 'pw', code: '123456', extra: 'dropped' } },
    path: '/internal/totp/disable',
    body: { password: 'pw', code: '123456' },
    numericUserId: true,
  },
]

beforeAll(installNitroGlobals)
beforeEach(() => {
  resetMocks()
  mocks.callUserService.mockResolvedValue({ ok: true })
})

describe.each(cases)('$route', ({ route, input, path, method, body, numericUserId }) => {
  it('forwards the request to the user service on behalf of the logged-in user', async () => {
    const handler = await loadRoute(route)
    const result = await handler(makeEvent({ user: asUser({ id: '7' }), ...input }))

    expect(result).toEqual({ ok: true })
    const call = lastServiceCall()
    expect(call.path).toBe(path)
    expect(call.options.method).toBe(method)
    expect(call.options.body).toEqual(body)
    expect(call.options.userId).toBe(numericUserId ? 7 : '7')
  })

  it('rejects anonymous requests without calling the user service', async () => {
    const handler = await loadRoute(route)

    await expect(handler(makeEvent({ ...input }))).rejects.toMatchObject({ statusCode: 401 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })

  it('passes errors from the user service on to the client', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 409, statusMessage: 'Conflict' })
    const handler = await loadRoute(route)

    await expect(handler(makeEvent({ user: asUser(), ...input }))).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('chats/[id]/messages.get.ts', () => {
  const run = async (query: Record<string, unknown>, id = '5') =>
    (await loadRoute('chats/[id]/messages.get.ts'))(makeEvent({ user: asUser(), params: { id }, query }))

  beforeEach(() => mocks.callUserService.mockResolvedValue([]))

  it('requests the history without a query when none was given', async () => {
    await run({})

    expect(lastServiceCall().path).toBe('/chats/5/messages')
    expect(lastServiceCall().options.method).toBe('GET')
  })

  it('forwards only before and limit', async () => {
    await run({ before: '40', limit: '20', other: 'dropped' })

    expect(lastServiceCall().path).toBe('/chats/5/messages?before=40&limit=20')
  })

  it('skips repeated query values', async () => {
    await run({ before: ['1', '2'], limit: '20' })

    expect(lastServiceCall().path).toBe('/chats/5/messages?limit=20')
  })

  it('encodes the conversation id so it cannot change the path', async () => {
    await run({}, '5/../../admin')

    expect(lastServiceCall().path).toBe('/chats/5%2F..%2F..%2Fadmin/messages')
  })

  it('rejects anonymous requests', async () => {
    await expect((await loadRoute('chats/[id]/messages.get.ts'))(makeEvent({ params: { id: '5' } })))
      .rejects.toMatchObject({ statusCode: 401 })
  })
})

describe('friends/accepted.get.ts', () => {
  it('returns accepted friends only', async () => {
    mocks.callUserService.mockResolvedValue([
      { id: '2', name: 'bob', friendship: 'friends' },
      { id: '3', name: 'carol', friendship: 'incoming' },
      { id: '4', name: 'dave', friendship: 'outgoing' },
    ])
    const result = await (await loadRoute('friends/accepted.get.ts'))(makeEvent({ user: asUser() }))

    expect(result).toEqual([{ id: '2', name: 'bob', friendship: 'friends' }])
    expect(lastServiceCall().path).toBe('/friends')
  })

  it('rejects anonymous requests', async () => {
    await expect((await loadRoute('friends/accepted.get.ts'))(makeEvent())).rejects.toMatchObject({ statusCode: 401 })
  })
})

describe('auth/oauth/unlink.post.ts', () => {
  it.each([[undefined], [''], ['gitlab'], ['constructor'], [{ toString: 'github' }]])(
    'rejects the provider %j without calling the user service',
    async (provider) => {
      const handler = await loadRoute('auth/oauth/unlink.post.ts')

      await expect(handler(makeEvent({ user: asUser(), body: { provider } }))).rejects.toMatchObject({ statusCode: 400 })
      expect(mocks.callUserService).not.toHaveBeenCalled()
    },
  )
})
