import type { H3Event } from 'h3'
import { redisPub, redisPubReady } from './redis'

// Failed-attempt counters kept in Redis. A key is locked once it reaches `max` failures
// inside the window; a success clears it.
export type Limit = { key: string; max: number; windowSeconds: number }

export const LOGIN_ACCOUNT_LIMIT = (login: string): Limit =>
  ({ key: `rl:login:account:${login}`, max: 10, windowSeconds: 15 * 60 })
export const LOGIN_IP_LIMIT = (ip: string): Limit =>
  ({ key: `rl:login:ip:${ip}`, max: 50, windowSeconds: 15 * 60 })
// Shared by TOTP codes and recovery codes, so the two cannot be guessed in parallel.
export const TOTP_LIMIT = (userId: number): Limit =>
  ({ key: `rl:totp:${userId}`, max: 5, windowSeconds: 5 * 60 })

async function redis() {
  await redisPubReady
  return redisPub
}

// Returns the seconds left on the lock, or 0 if the key is not locked.
export async function lockedFor(limit: Limit): Promise<number> {
  const client = await redis()
  const count = Number(await client.get(limit.key) ?? 0)
  if (count < limit.max)
    return 0
  return Math.max(await client.ttl(limit.key), 1)
}

export async function recordFailure(limit: Limit): Promise<void> {
  const client = await redis()
  const count = await client.incr(limit.key)
  if (count === 1)
    await client.expire(limit.key, limit.windowSeconds)
}

export async function clearFailures(limit: Limit): Promise<void> {
  await (await redis()).del(limit.key)
}

// Throws 429 if any of the limits is locked.
export async function assertNotLocked(event: H3Event, ...limits: Limit[]): Promise<void> {
  let wait = 0
  for (const limit of limits)
    wait = Math.max(wait, await lockedFor(limit))
  if (wait === 0)
    return
  setResponseHeader(event, 'retry-after', wait)
  throw createError({ statusCode: 429, statusMessage: 'Too many attempts. Try again later.' })
}

// Marks a TOTP time step as used. Returns false if it was already used, so a code
// cannot be replayed inside its validity window.
export async function claimTotpStep(userId: number, step: number): Promise<boolean> {
  const client = await redis()
  const res = await client.set(`totp:used:${userId}:${step}`, '1', { NX: true, EX: 120 })
  return res === 'OK'
}
