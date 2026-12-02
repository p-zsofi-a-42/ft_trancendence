import { eq } from 'drizzle-orm'

// Internal route: only the web service calls this, and it must present a service token.
// User login either by username or email
export default defineEventHandler(async (event) => {
  if (!(await hasServiceToken(event))) {
    setResponseStatus(event, 401)
    return { message: 'Unauthorized' }
  }
  // User will either put username or email along with the password
  // Read the field and decide which one to use for login (username or email)
  const { login, password } = await readJsonBody(event)
  // accept either username or email for login
  if (typeof login !== 'string' || !login.trim() || login.length > 320
    || typeof password !== 'string' || !password) {
    setResponseStatus(event, 400)
    return { message: 'Invalid login data' }
  }
  // trim whitespace from login input
  const trimmedLogin = login.trim()
  // normalize email and username to lowercase for consistent comparison
  let cleanEmail: string | undefined
  if (trimmedLogin && typeof trimmedLogin === 'string' && trimmedLogin.includes('@'))
    cleanEmail = trimmedLogin.toLowerCase()
  let cleanUsername: string | undefined
  if (trimmedLogin && typeof trimmedLogin === 'string' && !trimmedLogin.includes('@'))
    cleanUsername = trimmedLogin.toLowerCase()

  // query the user TABLE by normalized username or email
  const clientIp = getHeader(event, 'x-client-ip')
  const limits = [LOGIN_ACCOUNT_LIMIT(trimmedLogin.toLowerCase()), ...(clientIp ? [LOGIN_IP_LIMIT(clientIp)] : [])]
  await assertNotLocked(event, ...limits)
  const [user] = await db.select().from(users).where(
    cleanUsername ? eq(users.name, cleanUsername) : eq(users.email, cleanEmail)
  ).limit(1)
  // OAuth-only accounts have no password; reject them here instead of hashing against null.
  // A password longer than the registration limit cannot be right, so it is not hashed either.
  if (!user || !user.passwordHash || password.length > MAX_PASSWORD_LENGTH
    || !(await passwordHasher.verify(user.passwordHash, password))) {
    await Promise.all(limits.map(recordFailure))
    setResponseStatus(event, 401)
    return { message: 'Invalid username or password' }
  }
  await clearFailures(limits[0])
  return {
    message: 'Login successful',
    user: { id: String(user.id), name: user.name, email: user.email },
    totpRequired: user.totpEnabled, // BFF must call verify.post.ts before issuing a session if true
    role: user.role
  }
})
