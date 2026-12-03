// Forwards login to the user service. Only this route creates the full Nuxt session;
// if 2FA is required, it stashes a pending-auth marker instead (never logs the user in yet).
// The client IP comes from X-Forwarded-For: web is only reachable through Caddy, which overwrites
// any value sent by the client with the real peer address.
export default defineEventHandler(async (event) => {
  // if a user is logged in, we might want to handle that case (e.g., log them out or return an error)
  const session = await getUserSession(event)
  if (session?.user) {
    clearUserSession(event)
  }
  const body = await readBody(event)
  const { user, totpRequired, role } = await callUserService<{
    message: string
    user: { id: string; name: string; email: string }
    totpRequired: boolean
    role: string
  }>('/internal/login', { body, clientIp: getRequestIP(event, { xForwardedFor: true }) })

  if (totpRequired) {
    // `secure` is server-only (nuxt-auth-utils encrypts it, never sends it to the browser).
    // No top-level `user` is set, so requireUserSession/loggedIn still treats 
    // this as unauthenticated.
    await startPendingTotp(event, user.id)
    return { message: 'TOTP verification required', totpRequired: true }
  }

  await setUserSession(event, { user: { ...user, role } })
  return { message: 'Login successful', user: { ...user, role } }
})