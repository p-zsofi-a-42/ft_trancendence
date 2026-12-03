// Route for user registration
import {normalizeEmail, normalizeName, isValidPassword } from '../../utils/validation'
import { hasServiceToken } from '../../utils/auth'
/**
 * Reads Json body (name, email, password) from the request.
 * Validates the input and ensures the username is unique.
 * Hashes the password and inserts the new user into the database.
 * Returns a success message and the created user's information.
 */
export default defineEventHandler(async (event) => {
  if (!(await hasServiceToken(event))) {
    setResponseStatus(event, 401)
    return { message: 'Unauthorized' }
  }
  const { name, email, password } = await readJsonBody(event)
  const normalizedName = normalizeName(name)
  // Password accounts need an email (database constraint users_password_requires_email)
  const normalizedEmail = normalizeEmail(email)
  if (normalizedName === null || !isValidPassword(password) || normalizedEmail === null)
  {
    setResponseStatus(event, 400)
    return { message: 'Invalid registration data' }
  }
  // Hash the password for secure storage
  const passwordHash = await passwordHasher.make(password)
  // Insert the new user into the database
  try {
    const [created] = await db
    .insert(users)
    .values({ name: normalizedName, email: normalizedEmail, passwordHash })
    .returning({ id: users.id })

    return {
      message: 'Registration successful',
      user: { id: String(created.id), name: normalizedName, email: normalizedEmail },
    }
  } catch (error) {
    // error handling for unique constraint violations and other database errors
    // Constraint names come from db/schema.sql (Postgres default: <table>_<column>_key)
    if ((error.code ?? error.cause?.code) === '23505') {
      const constraint = error.constraint ?? error.cause?.constraint
      if (constraint === 'users_name_key') {
        setResponseStatus(event, 409)
        return { message: 'Username already taken' }
      }
      if (constraint === 'users_email_key' || constraint === 'users_email_lower_key') {
        setResponseStatus(event, 409)
        return { message: 'Email already taken' }
      }
    }
    setResponseStatus(event, 500)
    return { message: 'Failed to create user' }
  }
})
