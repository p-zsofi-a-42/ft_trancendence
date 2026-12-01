import { eq } from 'drizzle-orm'

/**
 * @brief Disables TOTP 2FA for a user. Clears the secret and flag, and deletes all
 *        recovery codes (used or not) so a future `setup` starts from a clean slate.
 *        Re-authenticates first, so a stolen session cannot silently drop 2FA: the password
 *        (when the account has one) and a current TOTP code or an unused recovery code are required.
 * @body   { password?, code }
 * @return 200 { message } - TOTP disabled
 *         400 { message } - password or code missing/incorrect
 *         401 { message } - missing/invalid service token
 *         404 { message } - user not found
 *         409 { message } - TOTP is not enabled for this user
 *         429 { message } - too many failed attempts
 */
export default defineEventHandler(async (event) => {
  const userId = await getServiceUserId(event)
  if (userId === null) {
    setResponseStatus(event, 401)
    return { message: 'Unauthorized' }
  }

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) {
    setResponseStatus(event, 404)
    return { message: 'User not found' }
  }
  if (!user.totpEnabled) {
    setResponseStatus(event, 409)
    return { message: 'TOTP is not enabled for this user' }
  }

  const { password, code } = await readJsonBody(event)
  await assertNotLocked(event, TOTP_LIMIT(user.id))
  if (user.passwordHash) {
    if (typeof password !== 'string' || !password || password.length > MAX_PASSWORD_LENGTH) {
      setResponseStatus(event, 400)
      return { message: 'Password is required' }
    }
    if (!(await passwordHasher.verify(user.passwordHash, password))) {
      await recordFailure(TOTP_LIMIT(user.id))
      setResponseStatus(event, 400)
      return { message: 'Password is incorrect' }
    }
  }
  if (typeof code !== 'string' || !code.trim() || code.length > 64) {
    setResponseStatus(event, 400)
    return { message: 'A TOTP or recovery code is required' }
  }
  const trimmed = code.trim()
  const valid = user.totpSecret && /^\d{6}$/.test(trimmed)
    ? await checkTotpCode(event, user.id, user.totpSecret, trimmed)
    : await checkRecoveryCode(event, user.id, trimmed)
  if (!valid) {
    setResponseStatus(event, 400)
    return { message: 'Invalid TOTP or recovery code' }
  }
  // Clear state and wipe old recovery codes together, so a future setup starts clean
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ totpEnabled: false, totpSecret: null })
      .where(eq(users.id, user.id))
    await tx.delete(totpRecoveryCodes).where(eq(totpRecoveryCodes.userId, user.id))
  })

  return { message: 'TOTP disabled' }
})

// EXAMPLE RESPONSES
/*
// 200 OK
{ "message": "TOTP disabled" }

// 409 Conflict
{ "message": "TOTP is not enabled for this user" }

// 401 Unauthorized
{ "message": "Unauthorized" }

// 404 Not Found
{ "message": "User not found" }
*/