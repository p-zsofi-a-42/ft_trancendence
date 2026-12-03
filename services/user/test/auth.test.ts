import { describe, expect, it } from 'vitest'
import { api, createUser, pool, serviceToken, useCleanDatabase } from './helpers'

useCleanDatabase()

describe('service token', () => {
  const routes = [
    ['GET', '/users/me'],
    ['GET', '/friends'],
    ['GET', '/blocks'],
    ['GET', '/chats'],
    ['POST', '/users/search'],
    ['POST', '/friends/add'],
  ] as const

  it.each(routes)('%s %s needs a token', async (method, path) => {
    const res = await api(path, { method, body: method === 'POST' ? { id: '2', query: 'a' } : undefined })

    expect(res.status).toBe(401)
  })

  it.each([
    ['signed with another secret', { secret: 'another-secret-another-secret-another!' }],
    ['meant for another audience', { audience: 'ws' }],
    ['issued by someone else', { issuer: 'game' }],
    ['expired', { expiresIn: '-10s' }],
  ])('rejects a token that is %s', async (_label, overrides) => {
    const user = await createUser()
    const res = await api('/users/me', { token: await serviceToken(user.id, overrides) })

    expect(res.status).toBe(401)
  })

  it('rejects a token without a signature', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')
    const payload = Buffer.from(JSON.stringify({ sub: '1', iss: 'web', aud: 'user', exp: 9999999999 })).toString('base64url')
    const res = await api('/users/me', { token: `${header}.${payload}.` })

    expect(res.status).toBe(401)
  })

  it('rejects a token for a user that does not exist', async () => {
    const res = await api('/users/me', { as: 9999 })

    expect(res.status).toBe(401)
  })

  it.each([
    ['not a number', 'abc'],
    ['zero', '0'],
    ['negative', '-5'],
    ['too large to be an id', '99999999999999999999'],
    ['the service marker', 'service'],
  ])('rejects a token whose subject is %s', async (_label, subject) => {
    const res = await api('/users/me', { as: subject })

    expect(res.status).toBe(401)
  })
})

// These routes run before there is a user, so the web service proves itself with a token that has no user.
describe('routes without a user', () => {
  const routes = [
    ['/internal/login', { login: 'alice', password: 'password123' }],
    ['/internal/register', { name: 'alice', email: 'a@example.com', password: 'password123' }],
    ['/internal/oauth/login', { provider: 'github', providerUserId: '1', accessTokenEnc: 'x' }],
    ['/internal/oauth/register', { provider: 'github', providerUserId: '1', accessTokenEnc: 'x', login: 'alice' }],
  ] as const

  it.each(routes)('%s refuses callers without a token', async (path, body) => {
    expect((await api(path, { body, anonymous: true })).status).toBe(401)
  })

  it.each(routes)('%s refuses a token signed with another secret', async (path, body) => {
    const token = await serviceToken('service', { secret: 'another-secret-another-secret-another!' })
    expect((await api(path, { body, token })).status).toBe(401)
  })

  it('does not create a user for a caller without a token', async () => {
    await api('/internal/register', { body: { name: 'mallory', email: 'm@example.com', password: 'password123' }, anonymous: true })

    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(0)
  })

  it('does not accept a token meant for the game service', async () => {
    const token = await serviceToken('service', { audience: 'game' })
    expect((await api('/internal/login', { body: { login: 'a', password: 'b' }, token })).status).toBe(401)
  })
})

describe('POST /internal/register', () => {
  it('creates a user and returns the id, name and email', async () => {
    const res = await api('/internal/register', { body: { name: 'Alice', email: 'Alice@Example.com', password: 'password123' } })

    expect(res.status).toBe(200)
    expect(res.body.user).toEqual({ id: expect.stringMatching(/^\d+$/), name: 'alice', email: 'alice@example.com' })
  })

  it('stores the password only as a hash', async () => {
    await createUser({ name: 'alice', password: 'password123' })
    const { rows } = await pool.query('SELECT password_hash, role, totp_enabled FROM users')

    expect(rows[0].password_hash).not.toContain('password123')
    expect(rows[0].password_hash).toMatch(/^\$scrypt\$/)
    expect(rows[0].role).toBe('user')
    expect(rows[0].totp_enabled).toBe(false)
  })

  it('never makes a new user an admin, whatever the request says', async () => {
    const res = await api('/internal/register', { body: { name: 'mallory', email: 'm@example.com', password: 'password123', role: 'admin' } })

    expect(res.status).toBe(200)
    const { rows } = await pool.query('SELECT role FROM users')
    expect(rows[0].role).toBe('user')
  })

  it('treats usernames case-insensitively', async () => {
    await createUser({ name: 'Alice' })
    const res = await api('/internal/register', { body: { name: 'ALICE', email: 'other@example.com', password: 'password123' } })

    expect(res.status).toBe(409)
    expect(res.body.message).toBe('Username already taken')
  })

  it('rejects an email that is already used', async () => {
    await createUser({ email: 'taken@example.com' })
    const res = await api('/internal/register', { body: { name: 'bobby', email: 'TAKEN@example.com', password: 'password123' } })

    expect(res.status).toBe(409)
    expect(res.body.message).toBe('Email already taken')
  })

  it.each([
    ['no name', { email: 'a@b.co', password: 'password123' }],
    ['an empty name', { name: '', email: 'a@b.co', password: 'password123' }],
    ['a name with @', { name: 'a@bcd', email: 'a@b.co', password: 'password123' }],
    ['a name that is not text', { name: 5, email: 'a@b.co', password: 'password123' }],
    ['a name shorter than four characters', { name: 'abc', email: 'a@b.co', password: 'password123' }],
    ['a name longer than 39 characters', { name: 'a'.repeat(40), email: 'a@b.co', password: 'password123' }],
    ['a name with a space', { name: 'john doe', email: 'a@b.co', password: 'password123' }],
    ['a name with a control character', { name: 'john\ndoe', email: 'a@b.co', password: 'password123' }],
    ['a name with a look-alike letter', { name: 'аlice', email: 'a@b.co', password: 'password123' }],
    ['no password', { name: 'alice', email: 'a@b.co' }],
    ['an empty password', { name: 'alice', email: 'a@b.co', password: '' }],
    ['a one-character password', { name: 'alice', email: 'a@b.co', password: 'a' }],
    ['a seven-character password', { name: 'alice', email: 'a@b.co', password: '1234567' }],
    ['a password longer than 128 characters', { name: 'alice', email: 'a@b.co', password: 'x'.repeat(129) }],
    ['a password that is not text', { name: 'alice', email: 'a@b.co', password: 12345678 }],
    ['an email without @', { name: 'alice', email: 'nope', password: 'password123' }],
    ['an email without a domain dot', { name: 'alice', email: 'a@b', password: 'password123' }],
    ['an email with a space', { name: 'alice', email: 'a b@c.de', password: 'password123' }],
    ['an email longer than 254 characters', { name: 'alice', email: `${'a'.repeat(250)}@b.co`, password: 'password123' }],
    ['an empty email', { name: 'alice', email: '', password: 'password123' }],
    ['no email field', { name: 'alice', password: 'password123' }],
  ])('rejects %s', async (_label, body) => {
    const res = await api('/internal/register', { body })

    expect(res.status).toBe(400)
    const { rows } = await pool.query('SELECT id FROM users')
    expect(rows).toHaveLength(0)
  })

  it('accepts the shortest and longest allowed password, and a name of 39 characters', async () => {
    expect((await api('/internal/register', { body: { name: 'a'.repeat(39), email: 'a@b.co', password: '12345678' } })).status).toBe(200)
    expect((await api('/internal/register', { body: { name: 'bobby', email: 'b@b.co', password: 'x'.repeat(128) } })).status).toBe(200)
  })

  it('treats a body that is not JSON as invalid data', async () => {
    const res = await api('/internal/register', { raw: 'not json', headers: { 'content-type': 'application/json' } })

    expect(res.status).toBe(400)
  })

  it('refuses a name that could break out of a SQL statement, without touching the database', async () => {
    const res = await api('/internal/register', { body: { name: `x'; DROP TABLE users;--`, email: 'x@example.com', password: 'password123' } })

    expect(res.status).toBe(400)
    expect((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(0)
  })
})

describe('POST /internal/login', () => {
  it('logs in with the username', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await api('/internal/login', { body: { login: 'alice', password: user.password } })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      message: 'Login successful',
      user: { id: String(user.id), name: 'alice', email: 'alice@example.com' },
      totpRequired: false,
      role: 'user',
    })
  })

  it('logs in with the email, ignoring case and surrounding spaces', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await api('/internal/login', { body: { login: '  ALICE@Example.com ', password: user.password } })

    expect(res.status).toBe(200)
    expect(res.body.user.id).toBe(String(user.id))
  })

  it('ignores case in the username', async () => {
    const user = await createUser({ name: 'alice' })

    expect((await api('/internal/login', { body: { login: 'ALICE', password: user.password } })).status).toBe(200)
  })

  it('reports the role of an admin', async () => {
    const admin = await createUser({ role: 'admin' })
    const res = await api('/internal/login', { body: { login: admin.name, password: admin.password } })

    expect(res.body.role).toBe('admin')
  })

  it('answers the same for a wrong password and an unknown user', async () => {
    const user = await createUser({ name: 'alice' })
    const wrongPassword = await api('/internal/login', { body: { login: 'alice', password: 'wrong-password' } })
    const unknownUser = await api('/internal/login', { body: { login: user.name + '-nope', password: user.password } })

    expect(wrongPassword.status).toBe(401)
    expect(unknownUser.status).toBe(401)
    expect(unknownUser.body).toEqual(wrongPassword.body)
  })

  it('does not accept the password hash as the password', async () => {
    const user = await createUser({ name: 'alice' })
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id])
    const res = await api('/internal/login', { body: { login: 'alice', password: rows[0].password_hash } })

    expect(res.status).toBe(401)
  })

  it('does not let a password-less OAuth account log in with an empty or any password', async () => {
    await pool.query(`INSERT INTO users (name, email) VALUES ('octo', 'octo@example.com')`)

    for (const password of ['x', 'null', 'password123']) {
      expect((await api('/internal/login', { body: { login: 'octo', password } })).status).toBe(401)
    }
  })

  it.each([
    ['no login', { password: 'password123' }],
    ['a blank login', { login: '   ', password: 'password123' }],
    ['no password', { login: 'alice' }],
    ['an empty password', { login: 'alice', password: '' }],
    ['a login that is not text', { login: { $ne: '' }, password: 'password123' }],
    ['a password that is not text', { login: 'alice', password: { $ne: '' } }],
  ])('rejects %s', async (_label, body) => {
    await createUser({ name: 'alice' })

    expect((await api('/internal/login', { body })).status).toBe(400)
  })

  it('reports that 2FA is required without letting the login finish', async () => {
    const user = await createUser({ name: 'alice' })
    await pool.query('UPDATE users SET totp_enabled = true, totp_secret = $2 WHERE id = $1', [user.id, 'JBSWY3DPEHPK3PXP'])
    const res = await api('/internal/login', { body: { login: 'alice', password: user.password } })

    expect(res.status).toBe(200)
    expect(res.body.totpRequired).toBe(true)
  })
})

describe('login rate limit', () => {
  const login = (loginName: string, password: string, headers: Record<string, string> = {}) =>
    api('/internal/login', { body: { login: loginName, password }, headers })

  it('locks the account for further attempts after ten wrong passwords, even with the right one', async () => {
    const user = await createUser({ name: 'alice' })
    for (let i = 0; i < 10; i++)
      expect((await login('alice', 'wrong-password')).status).toBe(401)

    const locked = await login('alice', user.password)
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('counts the username and the email of the same account separately but locks each one', async () => {
    const user = await createUser({ name: 'alice' })
    for (let i = 0; i < 10; i++)
      await login('alice@example.com', 'wrong-password')

    expect((await login('alice@example.com', user.password)).status).toBe(429)
  })

  it('does not lock other accounts', async () => {
    await createUser({ name: 'alice' })
    const bob = await createUser({ name: 'bobby' })
    for (let i = 0; i < 10; i++)
      await login('alice', 'wrong-password')

    expect((await login('bobby', bob.password)).status).toBe(200)
  })

  it('counts guesses against names that do not exist too, so accounts cannot be probed', async () => {
    for (let i = 0; i < 10; i++)
      await login('nobody', 'wrong-password')

    expect((await login('nobody', 'wrong-password')).status).toBe(429)
  })

  it('starts counting again after a successful login', async () => {
    const user = await createUser({ name: 'alice' })
    for (let i = 0; i < 9; i++)
      await login('alice', 'wrong-password')
    expect((await login('alice', user.password)).status).toBe(200)
    for (let i = 0; i < 9; i++)
      await login('alice', 'wrong-password')

    expect((await login('alice', user.password)).status).toBe(200)
  })

  it('locks an address after 50 failed attempts, whichever accounts they were for', async () => {
    const user = await createUser({ name: 'alice' })
    const headers = { 'x-client-ip': '203.0.113.9' }
    for (let i = 0; i < 50; i++)
      await login(`nobody${i}`, 'wrong-password', headers)

    expect((await login('alice', user.password, headers)).status).toBe(429)
    expect((await login('alice', user.password, { 'x-client-ip': '203.0.113.10' })).status).toBe(200)
  })

  it('treats a password longer than any allowed one as wrong without hashing it', async () => {
    await createUser({ name: 'alice' })

    expect((await login('alice', 'x'.repeat(5000))).status).toBe(401)
  })
})
