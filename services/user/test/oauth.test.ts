import { describe, expect, it } from 'vitest'
import { api, createUser, enableTotp, pool, useCleanDatabase } from './helpers'

useCleanDatabase()

const identity = (overrides: Record<string, unknown> = {}) => ({
  provider: 'github',
  providerUserId: '4242',
  accessTokenEnc: 'enc-access',
  refreshTokenEnc: 'enc-refresh',
  accessTokenExpiresAt: '2030-01-01T00:00:00.000Z',
  login: 'octo',
  email: 'octo@example.com',
  ...overrides,
})

const register = (body: Record<string, unknown>) => api('/internal/oauth/register', { body })
const login = (body: Record<string, unknown>) => api('/internal/oauth/login', { body })
const link = (as: number | undefined, body: Record<string, unknown>) => api('/internal/oauth/link', { as, body })
const unlink = (as: number | undefined, provider: unknown) => api('/internal/oauth/unlink', { as, body: { provider } })
const accounts = (as: number | undefined) => api('/internal/oauth/accounts', { as })

describe('POST /internal/oauth/register', () => {
  it('creates a password-less user and links the GitHub identity', async () => {
    const res = await register(identity())

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      message: 'Registration successful',
      user: { id: '1', name: 'octo', email: 'octo@example.com', role: 'user' },
      totpRequired: false,
    })
    const { rows } = await pool.query('SELECT password_hash FROM users')
    expect(rows[0].password_hash).toBeNull()
    expect((await accounts(1)).body).toEqual(['github'])
  })

  it('stores the encrypted tokens it was given', async () => {
    await register(identity())
    const { rows } = await pool.query('SELECT provider_user_id, access_token_enc, refresh_token_enc, access_token_expires_at FROM oauth')

    expect(rows[0]).toMatchObject({ provider_user_id: '4242', access_token_enc: 'enc-access', refresh_token_enc: 'enc-refresh' })
    expect(new Date(rows[0].access_token_expires_at).toISOString()).toBe('2030-01-01T00:00:00.000Z')
  })

  it('works without a refresh token, an expiry date or an email', async () => {
    const res = await register(identity({ refreshTokenEnc: null, accessTokenExpiresAt: null, email: null }))

    expect(res.status).toBe(200)
    expect(res.body.user.email).toBeNull()
  })

  it('turns the login into a valid lower case user name', async () => {
    const res = await register(identity({ login: 'Octo.Cat_99!' }))

    expect(res.body.user.name).toBe('octocat_99')
  })

  it('falls back to "user" when nothing of the login is usable', async () => {
    expect((await register(identity({ login: '!!!' }))).body.user.name).toBe('user')
  })

  it('appends a number when the name is taken', async () => {
    await createUser({ name: 'octo' })
    const first = await register(identity({ providerUserId: '1', email: null }))
    const second = await register(identity({ providerUserId: '2', email: null }))

    expect(first.body.user.name).toBe('octo-2')
    expect(second.body.user.name).toBe('octo-3')
  })

  it('does not take over an existing account with the same email', async () => {
    const owner = await createUser({ email: 'octo@example.com' })
    const res = await register(identity())

    expect(res.status).toBe(200)
    expect(res.body.user.email).toBeNull()
    expect(Number(res.body.user.id)).not.toBe(owner.id)
    expect((await accounts(owner.id)).body).toEqual([])
  })

  it('stores the email in lower case', async () => {
    expect((await register(identity({ email: ' Octo@Example.COM ' }))).body.user.email).toBe('octo@example.com')
  })

  it('refuses an identity that is already linked', async () => {
    await register(identity())
    const res = await register(identity({ login: 'other' }))

    expect(res.status).toBe(409)
    expect((await pool.query('SELECT 1 FROM users')).rows).toHaveLength(1)
  })

  it('creates only one account when two first logins arrive at once', async () => {
    const results = await Promise.all([register(identity()), register(identity())])

    expect(results.map(r => r.status).sort()).toEqual([200, 409])
    expect((await pool.query('SELECT 1 FROM users')).rows).toHaveLength(1)
  })

  it.each([
    ['no provider', { provider: undefined }],
    ['an empty provider id', { providerUserId: '' }],
    ['a provider id that is not text', { providerUserId: 42 }],
    ['no access token', { accessTokenEnc: undefined }],
    ['no login', { login: '' }],
    ['an email that is not text', { email: 5 }],
    ['an invalid expiry', { accessTokenExpiresAt: 'tomorrow' }],
  ])('rejects %s', async (_label, overrides) => {
    expect((await register(identity(overrides))).status).toBe(400)
    expect((await pool.query('SELECT 1 FROM users')).rows).toHaveLength(0)
  })

  it('rejects an unknown provider', async () => {
    expect((await register(identity({ provider: 'gitlab' }))).status).toBe(400)
  })
})

describe('POST /internal/oauth/login', () => {
  it('logs in the linked user', async () => {
    await register(identity())
    const res = await login(identity({ accessTokenEnc: 'new-access' }))

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ user: { id: '1', name: 'octo', role: 'user' }, totpRequired: false })
  })

  it('stores the new access token and keeps the old refresh token when none is sent', async () => {
    await register(identity())
    await login(identity({ accessTokenEnc: 'new-access', refreshTokenEnc: null }))
    const { rows } = await pool.query('SELECT access_token_enc, refresh_token_enc FROM oauth')

    expect(rows[0]).toEqual({ access_token_enc: 'new-access', refresh_token_enc: 'enc-refresh' })
  })

  it('stores a new refresh token when one is sent', async () => {
    await register(identity())
    await login(identity({ refreshTokenEnc: 'newer-refresh' }))

    expect((await pool.query('SELECT refresh_token_enc FROM oauth')).rows[0].refresh_token_enc).toBe('newer-refresh')
  })

  it('answers 404 when no account is linked, so the caller can register one', async () => {
    expect((await login(identity())).status).toBe(404)
  })

  it('does not log in by name or email without a link', async () => {
    await createUser({ name: 'octo', email: 'octo@example.com' })

    expect((await login(identity())).status).toBe(404)
  })

  it('tells that 2FA is required for an account that has it', async () => {
    await register(identity())
    await enableTotp(1)

    expect((await login(identity())).body.totpRequired).toBe(true)
  })

  it('reports the role of an admin', async () => {
    await register(identity())
    await pool.query(`UPDATE users SET role = 'admin'`)

    expect((await login(identity())).body.user.role).toBe('admin')
  })

  it.each([
    ['no provider id', { providerUserId: undefined }],
    ['no access token', { accessTokenEnc: '' }],
    ['an invalid expiry', { accessTokenExpiresAt: 'x' }],
  ])('rejects %s', async (_label, overrides) => {
    expect((await login(identity(overrides))).status).toBe(400)
  })
})

describe('POST /internal/oauth/link', () => {
  it('links the identity to the user in the token', async () => {
    const user = await createUser()
    const res = await link(user.id, identity())

    expect(res.status).toBe(200)
    expect((await accounts(user.id)).body).toEqual(['github'])
    expect((await login(identity())).body.user.id).toBe(String(user.id))
  })

  it('refuses a second GitHub account for the same user', async () => {
    const user = await createUser()
    await link(user.id, identity())

    expect((await link(user.id, identity({ providerUserId: '999' }))).status).toBe(409)
  })

  it('refuses an identity that belongs to another user', async () => {
    const owner = await createUser()
    const other = await createUser()
    await link(owner.id, identity())

    expect((await link(other.id, identity())).status).toBe(409)
    expect((await accounts(other.id)).body).toEqual([])
  })

  it('needs a token', async () => {
    expect((await link(undefined, identity())).status).toBe(401)
  })

  it('answers 404 for a user that does not exist', async () => {
    expect((await link(999, identity())).status).toBe(404)
  })

  it('rejects an unknown provider and invalid data', async () => {
    const user = await createUser()

    expect((await link(user.id, identity({ provider: 'gitlab' }))).status).toBe(400)
    expect((await link(user.id, identity({ providerUserId: '' }))).status).toBe(400)
    expect((await link(user.id, identity({ accessTokenExpiresAt: 'x' }))).status).toBe(400)
  })
})

describe('POST /internal/oauth/unlink', () => {
  it('removes the link when the user has a password', async () => {
    const user = await createUser()
    await link(user.id, identity())

    expect((await unlink(user.id, 'github')).status).toBe(200)
    expect((await accounts(user.id)).body).toEqual([])
    expect((await login(identity())).status).toBe(404)
  })

  it('keeps the last way to log in of an account without a password', async () => {
    await register(identity())
    const res = await unlink(1, 'github')

    expect(res.status).toBe(409)
    expect((await accounts(1)).body).toEqual(['github'])
  })

  it('allows it once the account has a password', async () => {
    await register(identity())
    await api('/users/me/password', { method: 'PATCH', as: 1, body: { newPassword: 'brandnewpass', email: 'octo@example.com' } })

    expect((await unlink(1, 'github')).status).toBe(200)
  })

  it('answers 404 for a provider that is not linked', async () => {
    const user = await createUser()

    expect((await unlink(user.id, 'github')).status).toBe(404)
  })

  it('only removes the link of the user in the token', async () => {
    const first = await createUser()
    const second = await createUser()
    await link(first.id, identity())
    await link(second.id, identity({ providerUserId: '777' }))
    await unlink(first.id, 'github')

    expect((await accounts(second.id)).body).toEqual(['github'])
  })

  it.each([[undefined], [''], [5]])('rejects the provider %j', async (provider) => {
    const user = await createUser()

    expect((await unlink(user.id, provider)).status).toBe(400)
  })

  it('rejects an unknown provider', async () => {
    const user = await createUser()

    expect((await unlink(user.id, 'gitlab')).status).toBe(400)
  })

  it('needs a token', async () => {
    expect((await unlink(undefined, 'github')).status).toBe(401)
  })
})

describe('GET /internal/oauth/accounts', () => {
  it('is empty without links and lists only the links of the user in the token', async () => {
    const first = await createUser()
    const second = await createUser()
    await link(first.id, identity())

    expect((await accounts(first.id)).body).toEqual(['github'])
    expect((await accounts(second.id)).body).toEqual([])
  })

  it('needs a token', async () => {
    expect((await accounts(undefined)).status).toBe(401)
  })
})
