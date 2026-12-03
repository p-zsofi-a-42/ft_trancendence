import { createDecipheriv, randomBytes } from 'node:crypto'
import { SignJWT, decodeProtectedHeader, jwtVerify } from 'jose'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptToken } from '../../../server/utils/tokenCrypto'
import { callGameService } from '../../../server/utils/gameService'
import { callUserService, fetchUserServiceFile, signServiceToken } from '../../../server/utils/userService'
import { signWsTicket, verifyWsTicket } from '../../../server/utils/wsTicket'
import { asUser, HttpError, installNitroGlobals, loadRoute, makeEvent, mocks, resetMocks } from './harness'

const secret = 'unit-test-token-secret'
const key = new TextEncoder().encode(secret)
const userKey = new TextEncoder().encode('unit-test-user-token-secret')
const gameKey = new TextEncoder().encode('unit-test-game-token-secret')
const fetchMock = Object.assign(vi.fn(), { raw: vi.fn() })

beforeAll(() => {
  installNitroGlobals()
  vi.stubGlobal('$fetch', fetchMock)
})

beforeEach(() => {
  resetMocks()
  fetchMock.mockReset()
  fetchMock.raw.mockReset()
  mocks.runtimeConfig = { tokenSecret: secret, userTokenSecret: 'unit-test-user-token-secret', gameTokenSecret: 'unit-test-game-token-secret', userServiceUrl: 'http://user:4000', gameServiceUrl: 'http://game:8000' }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('callGameService', () => {
  it('proves who the user is with a signed token for the game service, not with a plain header', async () => {
    fetchMock.mockResolvedValue({})
    await callGameService('/api/game/ABC123', { method: 'GET', userId: 7 })

    const [url, options] = fetchMock.mock.calls[0]!
    expect(url).toBe('http://game:8000/api/game/ABC123')
    expect(options.headers).not.toHaveProperty('user-id')
    const { payload } = await jwtVerify(options.headers.authorization.slice('Bearer '.length), gameKey, { issuer: 'web', audience: 'game' })
    expect(payload.sub).toBe('7')
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(60)
  })

  it('does not accept a token meant for the user service', async () => {
    fetchMock.mockResolvedValue({})
    await callGameService('/api/game/ABC123', { method: 'GET', userId: 7 })
    const token = fetchMock.mock.calls[0]![1].headers.authorization.slice('Bearer '.length)

    await expect(jwtVerify(token, gameKey, { issuer: 'web', audience: 'user' })).rejects.toThrow()
  })

  it('is not signed with the user service secret', async () => {
    fetchMock.mockResolvedValue({})
    await callGameService('/api/game/ABC123', { method: 'GET', userId: 7 })
    const token = fetchMock.mock.calls[0]![1].headers.authorization.slice('Bearer '.length)

    await expect(jwtVerify(token, userKey)).rejects.toThrow()
  })
})

describe('service token', () => {
  it('identifies the user for the user service', async () => {
    const { payload, protectedHeader } = await jwtVerify(await signServiceToken(7), userKey, { issuer: 'web', audience: 'user' })

    expect(protectedHeader.alg).toBe('HS256')
    expect(payload.sub).toBe('7')
  })

  it('is valid for at most a minute', async () => {
    const { payload } = await jwtVerify(await signServiceToken('7'), userKey)

    expect(payload.exp! - payload.iat!).toBe(60)
  })

  it('cannot be verified with another secret', async () => {
    await expect(jwtVerify(await signServiceToken(7), new TextEncoder().encode('other'))).rejects.toThrow()
  })
})

describe('callUserService', () => {
  it('posts to the user service and returns its answer', async () => {
    fetchMock.mockResolvedValue({ ok: true })
    const result = await callUserService('/friends/add', { body: { id: '2' }, userId: 7 })

    expect(result).toEqual({ ok: true })
    const [url, options] = fetchMock.mock.calls[0]!
    expect(url).toBe('http://user:4000/friends/add')
    expect(options.method).toBe('POST')
    expect(options.body).toEqual({ id: '2' })
  })

  it('uses the given method', async () => {
    fetchMock.mockResolvedValue([])
    await callUserService('/friends', { method: 'GET', userId: 7 })

    expect(fetchMock.mock.calls[0]![1].method).toBe('GET')
  })

  it('authorizes the call with a token for the user', async () => {
    fetchMock.mockResolvedValue({})
    await callUserService('/users/me', { method: 'GET', userId: 7 })

    const header = fetchMock.mock.calls[0]![1].headers.authorization as string
    expect(header).toMatch(/^Bearer /)
    const { payload } = await jwtVerify(header.slice('Bearer '.length), userKey, { issuer: 'web', audience: 'user' })
    expect(payload.sub).toBe('7')
  })

  it('identifies the web service even for calls without a user, such as registration', async () => {
    fetchMock.mockResolvedValue({})
    await callUserService('/internal/register', { body: {} })

    const header = fetchMock.mock.calls[0]![1].headers.authorization as string
    const { payload } = await jwtVerify(header.slice('Bearer '.length), userKey, { issuer: 'web', audience: 'user' })
    expect(payload.sub).toBe('service')
  })

  it('forwards the client address when given one', async () => {
    fetchMock.mockResolvedValue({})
    await callUserService('/internal/login', { body: {}, clientIp: '203.0.113.9' })

    expect(fetchMock.mock.calls[0]![1].headers['x-client-ip']).toBe('203.0.113.9')
  })

  it('passes on the status and message of a failing user service', async () => {
    fetchMock.mockRejectedValue({ statusCode: 409, data: { message: 'Email already registered' } })

    await expect(callUserService('/internal/register')).rejects.toMatchObject({
      statusCode: 409, statusMessage: 'Email already registered',
    })
  })

  it('answers 502 when the user service cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED'))

    await expect(callUserService('/internal/register')).rejects.toMatchObject({
      statusCode: 502, statusMessage: 'User service unavailable',
    })
  })

  it('does not leak internal error details to the client', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:4000'))
    const error = await callUserService('/internal/register').catch(e => e as HttpError)

    expect(JSON.stringify(error)).not.toContain('10.0.0.5')
    expect((error as HttpError).statusMessage).toBe('User service unavailable')
  })
})

describe('fetchUserServiceFile', () => {
  it('returns the file and its content type', async () => {
    const data = new ArrayBuffer(4)
    fetchMock.raw.mockResolvedValue({ status: 200, ok: true, _data: data, headers: new Headers({ 'content-type': 'image/png' }) })

    expect(await fetchUserServiceFile('/users/2/avatar', 7)).toEqual({ data, type: 'image/png' })
    expect(fetchMock.raw.mock.calls[0]![0]).toBe('http://user:4000/users/2/avatar')
    expect(fetchMock.raw.mock.calls[0]![1].headers.authorization).toMatch(/^Bearer /)
  })

  it('falls back to a generic content type', async () => {
    fetchMock.raw.mockResolvedValue({ status: 200, ok: true, _data: new ArrayBuffer(1), headers: new Headers() })

    expect(await fetchUserServiceFile('/x', 7)).toMatchObject({ type: 'application/octet-stream' })
  })

  it('returns null for a missing file', async () => {
    fetchMock.raw.mockResolvedValue({ status: 404, ok: false, headers: new Headers() })

    expect(await fetchUserServiceFile('/x', 7)).toBeNull()
  })

  it.each([
    ['a server error', { status: 500, ok: false, headers: new Headers() }],
    ['an empty body', { status: 200, ok: true, _data: undefined, headers: new Headers() }],
  ])('answers 502 on %s', async (_label, response) => {
    fetchMock.raw.mockResolvedValue(response)

    await expect(fetchUserServiceFile('/x', 7)).rejects.toMatchObject({ statusCode: 502 })
  })
})

describe('websocket tickets', () => {
  it('are signed for one user, scope and resource', async () => {
    const { payload } = await jwtVerify(await signWsTicket(7, 'chat', '5'), key, { issuer: 'web', audience: 'ws' })

    expect(payload).toMatchObject({ sub: '7', scope: 'chat', resourceId: '5' })
  })

  it('expire after 15 seconds', async () => {
    const { payload } = await jwtVerify(await signWsTicket('7', 'presence', ''), key)

    expect(payload.exp! - payload.iat!).toBe(15)
  })

  it('verify with the claims of the ticket', async () => {
    const claims = await verifyWsTicket(await signWsTicket('7', 'game', 'ABC'))

    expect(claims).toMatchObject({ sub: '7', scope: 'game', resourceId: 'ABC' })
  })

  it('are rejected when signed with another secret', async () => {
    const forged = await new SignJWT({ scope: 'chat', resourceId: '5' })
      .setProtectedHeader({ alg: 'HS256' }).setSubject('7').setIssuer('web').setAudience('ws')
      .setExpirationTime('15s').sign(new TextEncoder().encode('other'))

    await expect(verifyWsTicket(forged)).rejects.toThrow()
  })

  it('are rejected when they are meant for the user service', async () => {
    await expect(verifyWsTicket(await signServiceToken(7))).rejects.toThrow()
  })

  it('are rejected after they expired', async () => {
    const ticket = await signWsTicket('7', 'chat', '5')
    vi.useFakeTimers({ now: Date.now() + 16_000, toFake: ['Date'] })

    await expect(verifyWsTicket(ticket)).rejects.toThrow()
  })

  it('are rejected when the payload was changed', async () => {
    const [header, , signature] = (await signWsTicket('7', 'chat', '5')).split('.')
    const payload = Buffer.from(JSON.stringify({ sub: '1', scope: 'chat', resourceId: '5', iss: 'web', aud: 'ws', exp: 9999999999 })).toString('base64url')

    await expect(verifyWsTicket(`${header}.${payload}.${signature}`)).rejects.toThrow()
  })

  it('cannot be created with the "none" algorithm', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')
    const payload = Buffer.from(JSON.stringify({ sub: '1', scope: 'chat', iss: 'web', aud: 'ws', exp: 9999999999 })).toString('base64url')

    expect(decodeProtectedHeader(`${header}.${payload}.`).alg).toBe('none')
    await expect(verifyWsTicket(`${header}.${payload}.`)).rejects.toThrow()
  })
})

describe.each([
  ['chats/[id]/ws-ticket.post.ts', { params: { id: '5' } }, { scope: 'chat', resourceId: '5' }],
  ['presence/ws-ticket.post.ts', {}, { scope: 'presence', resourceId: '' }],
])('%s', (route, input, claims) => {
  it('issues a ticket for the logged-in user and this resource only', async () => {
    const { ticket } = await (await loadRoute(route))(makeEvent({ user: asUser({ id: '7' }), ...input })) as { ticket: string }
    const { payload } = await jwtVerify(ticket, key, { issuer: 'web', audience: 'ws' })

    expect(payload).toMatchObject({ sub: '7', ...claims })
  })

  it('rejects anonymous requests', async () => {
    await expect((await loadRoute(route))(makeEvent({ ...input }))).rejects.toMatchObject({ statusCode: 401 })
  })
})

describe('chats/[id]/ws-ticket.post.ts membership', () => {
  const run = (id: string, userId = '99') =>
    loadRoute('chats/[id]/ws-ticket.post.ts').then(h => h(makeEvent({ user: asUser({ id: userId }), params: { id } })))

  it('does not issue a ticket for a conversation the user is not part of', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 404, statusMessage: 'Conversation not found' })

    await expect(run('5')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('asks the user service on behalf of the caller before signing', async () => {
    mocks.callUserService.mockResolvedValue([])
    const { ticket } = await run('5', '7') as { ticket: string }

    expect(mocks.callUserService).toHaveBeenCalledWith('/chats/5/messages?limit=1', { method: 'GET', userId: 7 })
    expect((await jwtVerify(ticket, key, { issuer: 'web', audience: 'ws' })).payload).toMatchObject({ sub: '7', resourceId: '5' })
  })

  it.each(['abc', '5/../6', '1234567890123456789', '5?x=1'])('rejects the malformed conversation id %s', async (id) => {
    await expect(run(id)).rejects.toMatchObject({ statusCode: 400 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })
})

describe('encryptToken', () => {
  const tokenKey = randomBytes(32)
  const decrypt = (value: string) => {
    const [iv, tag, data] = value.split(':').map(part => Buffer.from(part, 'base64')) as [Buffer, Buffer, Buffer]
    const decipher = createDecipheriv('aes-256-gcm', tokenKey, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  }

  beforeEach(() => {
    mocks.runtimeConfig = { oauthTokenKey: tokenKey.toString('base64') }
  })

  it('can be decrypted with the key', () => {
    expect(decrypt(encryptToken('secret-token'))).toBe('secret-token')
  })

  it('does not contain the plain token', () => {
    expect(encryptToken('secret-token')).not.toContain('secret-token')
  })

  it('differs on every call, so equal tokens cannot be recognised', () => {
    expect(encryptToken('secret-token')).not.toBe(encryptToken('secret-token'))
  })

  it('cannot be decrypted after it was changed', () => {
    const [iv, tag, data] = encryptToken('secret-token').split(':') as [string, string, string]
    const flipped = Buffer.from(data, 'base64')
    flipped[0] = flipped[0]! ^ 1

    expect(() => decrypt([iv, tag, flipped.toString('base64')].join(':'))).toThrow()
  })

  it.each([[16], [31], [33]])('refuses a key of %i bytes', (length) => {
    mocks.runtimeConfig = { oauthTokenKey: randomBytes(length).toString('base64') }

    expect(() => encryptToken('x')).toThrow(expect.objectContaining({ statusCode: 500 }))
  })
})
