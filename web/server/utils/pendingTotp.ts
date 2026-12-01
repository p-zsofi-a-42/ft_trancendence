// The login state between a correct password (or OAuth login) and the second factor.
// It lives in the sealed session cookie and expires, so a half-finished login cannot be
// kept around to guess codes at leisure.
const PENDING_TOTP_TTL_MS = 5 * 60 * 1000

export async function startPendingTotp(event: any, userId: string) {
  await setUserSession(event, { secure: { pendingTotpUserId: userId, pendingTotpAt: Date.now() } })
}

// Returns the user id waiting for the second factor, or null if there is none or it has expired.
export async function getPendingTotpUserId(event: any): Promise<number | null> {
  const { secure } = await getUserSession(event)
  if (!secure?.pendingTotpUserId)
    return null
  const startedAt = secure.pendingTotpAt
  if (typeof startedAt !== 'number' || Date.now() - startedAt > PENDING_TOTP_TTL_MS) {
    await clearUserSession(event)
    return null
  }
  return Number(secure.pendingTotpUserId)
}

// Runs the second-factor check. After too many failed codes the user service answers 429;
// the pending login is dropped then, so the password has to be entered again.
export async function checkPendingTotp<T>(event: any, check: () => Promise<T>): Promise<T> {
  try {
    return await check()
  } catch (err: any) {
    if (err?.statusCode === 429)
      await clearUserSession(event)
    throw err
  }
}
