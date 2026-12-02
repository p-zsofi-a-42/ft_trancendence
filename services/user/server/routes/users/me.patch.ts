import { eq } from 'drizzle-orm'
import {normalizeEmail, normalizeName} from '../../utils/validation'

// Updates the authenticated user's name and/or email. Omitted fields stay unchanged; an empty email clears it
// (rejected for accounts with a password, which need an email to log in).
export default defineEventHandler(async (event) => {
  const userId = await getServiceUserId(event)
  if (userId === null) {
    setResponseStatus(event, 401)
    return { message: 'Unauthorized' }
  }

  const { name, email } = await readJsonBody(event)
  const updates: { name?: string; email?: string | null } = {}

  if (name !== undefined) {
    // Lowercased like registration, so uniqueness is case-insensitive
    const normalized = normalizeName(name)
    if (normalized === null) {
      setResponseStatus(event, 400)
      return { message: 'Invalid name' }
    }
    updates.name = normalized
  }

  if (email !== undefined) {
    if (email === null || email === '') {
      updates.email = null
    } else {
      const normalized = normalizeEmail(email)
      if (normalized === null) {
        setResponseStatus(event, 400)
        return { message: 'Invalid email' }
      }
      // Lowercased like registration and login, so the email can be used to log in
      updates.email = normalized
    }
  }

  if (Object.keys(updates).length === 0) {
    setResponseStatus(event, 400)
    return { message: 'Nothing to update' }
  }

  try {
    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, userId))
      .returning({ id: users.id, name: users.name, email: users.email })
    if (!updated) {
      setResponseStatus(event, 401)
      return { message: 'Unauthorized' }
    }
    return { ...updated, id: String(updated.id) }
  } catch (err: any) {
    const code = err.code ?? err.cause?.code
    const constraint = err.constraint ?? err.cause?.constraint
    // The unique indexes reject a name or email taken by another user (also covers concurrent changes)
    if (code === '23505') {
      setResponseStatus(event, 409)
      return { message: String(constraint).startsWith('users_email') ? 'Email already taken' : 'Username already taken' }
    }
    if (code === '23514') {
      setResponseStatus(event, 400)
      return { message: 'An account with a password needs an email' }
    }
    throw err
  }
})
