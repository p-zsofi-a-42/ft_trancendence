import * as OTPAuth from 'otpauth'
import type { H3Event } from 'h3'
import { and, eq, isNull } from 'drizzle-orm'
import { db } from './db'
import { totpRecoveryCodes } from './schema'
import { passwordHasher } from './password'
import { TOTP_LIMIT, assertNotLocked, claimTotpStep, clearFailures, recordFailure } from './rateLimit'

const PERIOD_SECONDS = 30

function makeTotp(secret: string) {
  return new OTPAuth.TOTP({
    issuer: 'ft_transcendence',
    algorithm: 'SHA1',
    digits: 6,
    period: PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(secret),
  })
}

// Checks a 6-digit code against a base32 secret, allowing one 30s step of clock drift.
export function verifyTotpCode(secret: string, code: string): boolean {
  return makeTotp(secret).validate({ token: code, window: 1 }) !== null
}

// Verifies a login-time TOTP code with brute-force protection: throws 429 after too many
// failures, and accepts each time step only once so a captured code cannot be replayed.
export async function checkTotpCode(event: H3Event, userId: number, secret: string, code: string): Promise<boolean> {
  await assertNotLocked(event, TOTP_LIMIT(userId))
  const delta = makeTotp(secret).validate({ token: code, window: 1 })
  const step = delta === null ? null : Math.floor(Date.now() / 1000 / PERIOD_SECONDS) + delta
  if (step !== null && await claimTotpStep(userId, step)) {
    await clearFailures(TOTP_LIMIT(userId))
    return true
  }
  await recordFailure(TOTP_LIMIT(userId))
  return false
}

// Checks a recovery code against the user's unused ones and marks the match as used. Shares the
// TOTP failure counter, so the two cannot be guessed in parallel.
export async function checkRecoveryCode(event: H3Event, userId: number, code: string): Promise<boolean> {
  await assertNotLocked(event, TOTP_LIMIT(userId))
  // Hashes are salted, so we can't look up by codeHash directly - check against each unused one
  const unused = await db
    .select()
    .from(totpRecoveryCodes)
    .where(and(eq(totpRecoveryCodes.userId, userId), isNull(totpRecoveryCodes.usedAt)))
  let matchedId: number | null = null
  for (const row of unused) {
    if (await passwordHasher.verify(row.codeHash, code)) {
      matchedId = row.id
      break
    }
  }
  // The used_at IS NULL condition makes the claim atomic: of two concurrent requests
  // with the same code, only one gets a row back.
  const claimed = matchedId === null ? [] : await db
    .update(totpRecoveryCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(totpRecoveryCodes.id, matchedId), isNull(totpRecoveryCodes.usedAt)))
    .returning({ id: totpRecoveryCodes.id })
  if (claimed.length === 0) {
    await recordFailure(TOTP_LIMIT(userId))
    return false
  }
  await clearFailures(TOTP_LIMIT(userId))
  return true
}
