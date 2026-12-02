// Disables 2FA for the logged-in user. The user service requires the password (if the account has one)
// and a TOTP or recovery code, so a stolen session alone cannot turn 2FA off.
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const body = (await readBody<{ password?: unknown; code?: unknown }>(event)) ?? {}
  return callUserService('/internal/totp/disable', {
    body: { password: body.password, code: body.code },
    userId: Number(user.id),
  })
})