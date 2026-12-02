// Starts 2FA setup for the logged-in user. Returns the secret/QR data for the FE.
// Accounts with a password must confirm it, so a stolen session cannot enrol its own authenticator.
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const body = (await readBody<{ password?: unknown }>(event)) ?? {}
  return callUserService('/internal/totp/setup', {
    body: { password: body.password },
    userId: Number(user.id),
  })
})