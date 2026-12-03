import { SignJWT } from 'jose'
import { createClient } from 'redis'
import pg from 'pg'
import * as OTPAuth from 'otpauth'
import { afterAll, beforeEach, expect } from 'vitest'

const baseUrl = process.env.USER_SERVICE_URL ?? 'http://user-test:4000'
const databaseUrl = process.env.DATABASE_URL ?? ''
const tokenSecret = process.env.TOKEN_SECRET ?? ''

// The database is wiped before every test. Refuse to touch anything that is not the throwaway test database.
if (new URL(databaseUrl || 'postgres://invalid').hostname !== 'user-test-db') {
  throw new Error('Refusing to run: DATABASE_URL must point at the user-test-db service (use `make test-user-service`).')
}

export const pool = new pg.Pool({ connectionString: databaseUrl })
const redis = createClient({ url: process.env.REDIS_URL })

afterAll(async () => {
  await pool.end()
  if (redis.isOpen) await redis.quit()
})

// providers holds seed data (github) that the schema creates, so it is kept. Redis holds the
// failed-attempt counters and used TOTP steps, which must not leak from one test into the next.
export async function resetDatabase() {
  const { rows } = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'providers'`,
  )
  const tables = rows.map(r => `"${r.tablename}"`).join(', ')
  await pool.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`)
  if (!redis.isOpen) await redis.connect()
  await redis.flushDb()
}

// Every test file starts from an empty database.
export function useCleanDatabase() {
  beforeEach(resetDatabase)
}

// The token the web service signs for each request it forwards.
export async function serviceToken(userId: number | string, overrides: { secret?: string; audience?: string; issuer?: string; expiresIn?: string } = {}) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuer(overrides.issuer ?? 'web')
    .setAudience(overrides.audience ?? 'user')
    .setIssuedAt()
    .setExpirationTime(overrides.expiresIn ?? '60s')
    .sign(new TextEncoder().encode(overrides.secret ?? tokenSecret))
}

export interface ApiResponse<T = any> {
  status: number
  body: T
  headers: Headers
}

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  // Act as this user; omit for an unauthenticated call
  as?: number | string
  token?: string
  // Send no token at all, even to the routes that need the web service's token
  anonymous?: boolean
  raw?: BodyInit
  headers?: Record<string, string>
}

// Routes that run before there is a user: the web service identifies itself with a token that has no user.
const NO_USER_ROUTES = new Set(['/internal/login', '/internal/register', '/internal/oauth/login', '/internal/oauth/register'])

export async function api<T = any>(path: string, options: ApiOptions = {}): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { ...options.headers }
  let token = options.token
  if (token === undefined && options.as !== undefined)
    token = await serviceToken(options.as)
  if (token === undefined && !options.anonymous && NO_USER_ROUTES.has(path))
    token = await serviceToken('service')
  if (token) headers.authorization = `Bearer ${token}`
  let body: BodyInit | undefined = options.raw
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  const res = await fetch(`${baseUrl}${path}`, { method: options.method ?? (body ? 'POST' : 'GET'), headers, body })
  const text = await res.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : undefined
  } catch {
    // Not JSON (for example an image)
  }
  return { status: res.status, body: parsed as T, headers: res.headers }
}

export interface TestUser {
  id: number
  name: string
  email: string
  password: string
}

let counter = 0

// Registers a user through the API. Pass role: 'admin' to promote them directly in the database.
// Names the registration rules refuse (such as three letters) are set in the database afterwards:
// accounts created before the rules, or through OAuth, can have them, and everything else must keep working.
export async function createUser(overrides: Partial<{ name: string; email: string; password: string; role: 'user' | 'admin' }> = {}): Promise<TestUser> {
  counter++
  const name = overrides.name ?? `user${counter}`
  const email = overrides.email ?? `${name}@example.com`
  const password = overrides.password ?? 'password123'
  const registrable = /^[a-z0-9_-]{4,39}$/i.test(name)
  const res = await api('/internal/register', { body: { name: registrable ? name : `legacy${counter}`, email, password } })
  expect(res.status, `registering ${name}: ${JSON.stringify(res.body)}`).toBe(200)
  const id = Number(res.body.user.id)
  if (!registrable) {
    await pool.query(`UPDATE users SET name = $1 WHERE id = $2`, [name.toLowerCase(), id])
  }
  if (overrides.role === 'admin') {
    await pool.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [id])
  }
  return { id, name: name.toLowerCase(), email: email.toLowerCase(), password }
}

// Two users who are accepted friends.
export async function createFriends() {
  const a = await createUser()
  const b = await createUser()
  await api('/friends/add', { as: a.id, body: { id: String(b.id) } })
  await api('/friends/accept', { as: b.id, body: { id: String(a.id) } })
  return { a, b }
}

export const currentCode = (secret: string) =>
  new OTPAuth.TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) }).generate()

// A code from another time step that is outside the accepted window.
export const staleCode = (secret: string) =>
  new OTPAuth.TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) })
    .generate({ timestamp: Date.now() - 10 * 60_000 })

// Turns 2FA on for a user through the API and returns the secret and the recovery codes.
// Accounts with a password confirm it, so pass it if the user was created with a different one.
export async function enableTotp(userId: number, password = 'password123') {
  const setup = await api('/internal/totp/setup', { as: userId, body: { password } })
  expect(setup.status, `totp setup: ${JSON.stringify(setup.body)}`).toBe(200)
  const enabled = await api('/internal/totp/enable', { as: userId, body: { code: currentCode(setup.body.secret) } })
  expect(enabled.status).toBe(200)
  return { secret: setup.body.secret as string, recoveryCodes: enabled.body.recoveryCodes as string[] }
}

// Collects messages published to Redis channels that match the pattern, for example 'friends:changed:*'.
export async function listenToRedis(pattern: string) {
  const client = createClient({ url: process.env.REDIS_URL })
  await client.connect()
  const received: string[] = []
  await client.pSubscribe(pattern, (_message, channel) => {
    received.push(channel)
  })
  return {
    received,
    // Waits until the channels were published, in any order
    async expectChannels(expected: string[]) {
      await expect.poll(() => [...received].sort()).toEqual([...expected].sort())
    },
    async close() {
      await client.quit()
    },
  }
}
