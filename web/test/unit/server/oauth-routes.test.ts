import { createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptToken } from '../../../server/utils/tokenCrypto'
import { asUser, installNitroGlobals, lastServiceCall, loadRoute, makeEvent, mocks, resetMocks } from './harness'
import type { FakeEvent } from './harness'

const tokenKey = randomBytes(32)
const fetchMock = vi.fn()

beforeAll(() => {
  installNitroGlobals()
  vi.stubGlobal('encryptToken', encryptToken)
  vi.stubGlobal('$fetch', fetchMock)
})

beforeEach(() => {
  resetMocks()
  fetchMock.mockReset()
  mocks.runtimeConfig = {
    oauthGithubClientId: 'client-id',
    oauthGithubClientSecret: 'client-secret',
    oauthRedirectUri: 'http://localhost:3000/api/auth/oauth/callback',
    oauthTokenKey: tokenKey.toString('base64'),
  }
})

afterEach(() => {
  vi.useRealTimers()
})

function decrypt(value: string): string {
  const [iv, tag, data] = value.split(':').map(part => Buffer.from(part, 'base64')) as [Buffer, Buffer, Buffer]
  const decipher = createDecipheriv('aes-256-gcm', tokenKey, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

describe('auth/oauth/login.get.ts', () => {
  const start = async (query: Record<string, unknown>, user: ReturnType<typeof asUser> | null = null) => {
    const event = makeEvent({ query, user })
    const result = await (await loadRoute('auth/oauth/login.get.ts'))(event) as { redirect: string; status: number }
    return { event, result }
  }
  const cookie = (event: FakeEvent, name: string) => event.setCookies.find(c => c.name === name)

  it.each([[undefined], [''], ['gitlab'], ['constructor'], ['__proto__'], [['github', 'github']]])(
    'rejects the provider %j',
    async (provider) => {
      await expect(start({ provider })).rejects.toMatchObject({ statusCode: 400 })
    },
  )

  it('redirects to GitHub with PKCE and the redirect URI of the app', async () => {
    const { result } = await start({ provider: 'github' })

    expect(result.status).toBe(302)
    const url = new URL(result.redirect)
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/login/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-id',
      redirect_uri: 'http://localhost:3000/api/auth/oauth/callback',
      response_type: 'code',
      scope: 'read:user user:email',
      code_challenge_method: 'S256',
    })
  })

  it('sends the same state to GitHub that it stores in the cookie', async () => {
    const { event, result } = await start({ provider: 'github' })

    expect(new URL(result.redirect).searchParams.get('state')).toBe(cookie(event, 'oauth_state')!.value)
  })

  it('sends only the hash of the PKCE verifier to GitHub', async () => {
    const { event, result } = await start({ provider: 'github' })
    const verifier = cookie(event, 'oauth_pkce')!.value

    expect(new URL(result.redirect).searchParams.get('code_challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'))
    expect(result.redirect).not.toContain(verifier)
  })

  it('stores state, provider, intent and verifier in short-lived cookies that scripts cannot read', async () => {
    const { event } = await start({ provider: 'github' })

    expect(event.setCookies.map(c => c.name).sort()).toEqual(['oauth_intent', 'oauth_pkce', 'oauth_provider', 'oauth_state'])
    for (const c of event.setCookies) {
      expect(c.options).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', path: '/api/auth/oauth', maxAge: 600 })
    }
    expect(cookie(event, 'oauth_provider')!.value).toBe('github')
  })

  it('uses a new state and verifier for every attempt', async () => {
    const first = (await start({ provider: 'github' })).event
    const second = (await start({ provider: 'github' })).event

    expect(cookie(first, 'oauth_state')!.value).not.toBe(cookie(second, 'oauth_state')!.value)
    expect(cookie(first, 'oauth_pkce')!.value).not.toBe(cookie(second, 'oauth_pkce')!.value)
  })

  it('treats anything but intent=link as a login', async () => {
    const { event } = await start({ provider: 'github', intent: 'something' }, asUser())

    expect(cookie(event, 'oauth_intent')!.value).toBe('login')
  })

  it('remembers the link intent of a logged-in user', async () => {
    const { event } = await start({ provider: 'github', intent: 'link' }, asUser())

    expect(cookie(event, 'oauth_intent')!.value).toBe('link')
  })

  it('sends anonymous visitors who want to link to the login page and sets no cookies', async () => {
    const { event, result } = await start({ provider: 'github', intent: 'link' })

    expect(result).toEqual({ redirect: '/login', status: 302 })
    expect(event.setCookies).toHaveLength(0)
  })
})

describe('auth/oauth/callback.get.ts', () => {
  const goodCookies = { oauth_state: 'state-1', oauth_provider: 'github', oauth_intent: 'login', oauth_pkce: 'verifier-1' }
  const goodQuery = { code: 'code-1', state: 'state-1' }
  const serviceUser = { id: '7', name: 'alice', email: 'alice@example.com', role: 'user' }

  const callback = async (init: { query?: Record<string, unknown>; cookies?: Record<string, string>; user?: ReturnType<typeof asUser> | null } = {}) => {
    const event = makeEvent({ query: goodQuery, cookies: goodCookies, user: null, ...init })
    const result = await (await loadRoute('auth/oauth/callback.get.ts'))(event) as { redirect: string; status: number }
    return { event, result }
  }

  beforeEach(() => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('access_token')
        ? { access_token: 'gh-access', refresh_token: 'gh-refresh', expires_in: 3600 }
        : { id: 42, login: 'octo', email: 'octo@example.com' })
    mocks.callUserService.mockResolvedValue({ message: 'ok', user: serviceUser, totpRequired: false })
  })

  describe('validation', () => {
    it('reports an error from the provider', async () => {
      await expect(callback({ query: { error: 'access_denied', state: 'state-1' } })).rejects.toMatchObject({
        statusCode: 400, statusMessage: 'Provider returned error: access_denied',
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['no code', { state: 'state-1' }, goodCookies],
      ['no state', { code: 'code-1' }, goodCookies],
      ['a repeated code', { code: ['a', 'b'], state: 'state-1' }, goodCookies],
      ['no state cookie', goodQuery, { ...goodCookies, oauth_state: undefined }],
      ['no provider cookie', goodQuery, { ...goodCookies, oauth_provider: undefined }],
      ['no verifier cookie', goodQuery, { ...goodCookies, oauth_pkce: undefined }],
    ])('rejects a callback with %s', async (_label, query, cookies) => {
      await expect(callback({ query, cookies: cookies as Record<string, string> })).rejects.toMatchObject({
        statusCode: 400, statusMessage: 'Invalid OAuth callback',
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([['other-state'], ['state-12'], ['']])('rejects the state %j that does not match the cookie', async (state) => {
      await expect(callback({ query: { code: 'code-1', state } })).rejects.toMatchObject({ statusCode: 400 })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([['gitlab'], ['constructor']])('rejects the provider %j', async (provider) => {
      await expect(callback({ cookies: { ...goodCookies, oauth_provider: provider } })).rejects.toMatchObject({
        statusCode: 400, statusMessage: 'Unknown provider',
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['succeeds', {}],
      ['is denied', { query: { error: 'access_denied', state: 'state-1' } }],
      ['has a wrong state', { query: { code: 'c', state: 'nope' } }],
    ])('always clears the one-time cookies when the callback %s', async (_label, init) => {
      const event = makeEvent({ query: goodQuery, cookies: goodCookies, user: null, ...init })
      await (await loadRoute('auth/oauth/callback.get.ts'))(event).catch(() => undefined)

      expect(event.deletedCookies.map(c => c.name).sort()).toEqual(['oauth_intent', 'oauth_pkce', 'oauth_provider', 'oauth_state'])
      expect(event.deletedCookies.every(c => c.options.path === '/api/auth/oauth')).toBe(true)
    })
  })

  describe('talking to GitHub', () => {
    it('exchanges the code together with the PKCE verifier and keeps the secret on the server', async () => {
      await callback()

      const [url, options] = fetchMock.mock.calls[0]!
      expect(url).toBe('https://github.com/login/oauth/access_token')
      expect(options.method).toBe('POST')
      expect(Object.fromEntries(options.body)).toEqual({
        grant_type: 'authorization_code',
        client_id: 'client-id',
        client_secret: 'client-secret',
        code: 'code-1',
        redirect_uri: 'http://localhost:3000/api/auth/oauth/callback',
        code_verifier: 'verifier-1',
      })
    })

    it('reads the profile with the access token', async () => {
      await callback()

      const [url, options] = fetchMock.mock.calls[1]!
      expect(url).toBe('https://api.github.com/user')
      expect(options.headers.Authorization).toBe('Bearer gh-access')
    })

    it('does not log in when GitHub refuses the code', async () => {
      fetchMock.mockRejectedValue({ statusCode: 400 })

      await expect(callback()).rejects.toMatchObject({ statusCode: 400 })
      expect(mocks.callUserService).not.toHaveBeenCalled()
      expect(mocks.setUserSession).not.toHaveBeenCalled()
    })
  })

  describe('login and registration', () => {
    it('sends the provider identity with encrypted tokens to the user service', async () => {
      vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] })
      await callback()

      const { path, options } = lastServiceCall()
      const body = options.body as Record<string, string | null>
      expect(path).toBe('/internal/oauth/login')
      expect(body).toMatchObject({
        provider: 'github', providerUserId: '42', login: 'octo', email: 'octo@example.com',
        accessTokenExpiresAt: '2026-01-01T01:00:00.000Z',
      })
      expect(body.accessTokenEnc).not.toContain('gh-access')
      expect(decrypt(body.accessTokenEnc!)).toBe('gh-access')
      expect(decrypt(body.refreshTokenEnc!)).toBe('gh-refresh')
    })

    it('sends no refresh token or expiry when GitHub gave none', async () => {
      fetchMock.mockImplementation(async (url: string) =>
        url.includes('access_token') ? { access_token: 'gh-access' } : { id: 42, login: 'octo', email: null })
      await callback()

      expect(lastServiceCall().options.body).toMatchObject({ refreshTokenEnc: null, accessTokenExpiresAt: null, email: null })
    })

    it('logs in an existing account and opens the profile', async () => {
      const { event, result } = await callback()

      expect(mocks.callUserService).toHaveBeenCalledTimes(1)
      expect(mocks.setUserSession).toHaveBeenCalledWith(event, { user: serviceUser })
      expect(result).toEqual({ redirect: '/profile', status: 302 })
    })

    it('registers a new account when none is linked yet', async () => {
      mocks.callUserService
        .mockRejectedValueOnce({ statusCode: 404 })
        .mockResolvedValueOnce({ message: 'ok', user: serviceUser, totpRequired: false })
      const { result } = await callback()

      expect(mocks.callUserService.mock.calls.map(c => c[0])).toEqual(['/internal/oauth/login', '/internal/oauth/register'])
      expect(mocks.callUserService.mock.calls[1]![1].body).toEqual(mocks.callUserService.mock.calls[0]![1].body)
      expect(result).toEqual({ redirect: '/profile', status: 302 })
    })

    it('does not register when the login fails for another reason', async () => {
      mocks.callUserService.mockRejectedValue({ statusCode: 500 })

      await expect(callback()).rejects.toMatchObject({ statusCode: 500 })
      expect(mocks.callUserService).toHaveBeenCalledTimes(1)
      expect(mocks.setUserSession).not.toHaveBeenCalled()
    })

    it('asks for the second factor instead of logging in when the account has 2FA', async () => {
      mocks.callUserService.mockResolvedValue({ message: 'ok', user: serviceUser, totpRequired: true })
      const { result } = await callback()

      expect(result).toEqual({ redirect: '/login?totp=required', status: 302 })
      const [, session] = mocks.setUserSession.mock.calls[0]!
      expect(session).toEqual({ secure: { pendingTotpUserId: '7', pendingTotpAt: expect.any(Number) } })
      expect(session).not.toHaveProperty('user')
    })
  })

  describe('linking to the current account', () => {
    const linkCookies = { ...goodCookies, oauth_intent: 'link' }

    it('requires a logged-in user', async () => {
      await expect(callback({ cookies: linkCookies })).rejects.toMatchObject({ statusCode: 401 })
      expect(mocks.callUserService).not.toHaveBeenCalled()
    })

    it('links the identity to the logged-in user without changing the session', async () => {
      mocks.callUserService.mockResolvedValue({})
      const { result } = await callback({ cookies: linkCookies, user: asUser({ id: '9' }) })

      const { path, options } = lastServiceCall()
      expect(path).toBe('/internal/oauth/link')
      expect(options.userId).toBe(9)
      expect(options.body).toMatchObject({ provider: 'github', providerUserId: '42' })
      expect(mocks.setUserSession).not.toHaveBeenCalled()
      expect(result).toEqual({ redirect: '/profile?oauth=linked&provider=github', status: 302 })
    })

    it('reports a conflict when the identity is already linked elsewhere', async () => {
      mocks.callUserService.mockRejectedValue({ statusCode: 409 })
      const { result } = await callback({ cookies: linkCookies, user: asUser() })

      expect(result).toEqual({ redirect: '/profile?oauth=link_conflict&provider=github', status: 302 })
    })

    it('does not hide other errors', async () => {
      mocks.callUserService.mockRejectedValue({ statusCode: 500 })

      await expect(callback({ cookies: linkCookies, user: asUser() })).rejects.toMatchObject({ statusCode: 500 })
    })
  })
})
