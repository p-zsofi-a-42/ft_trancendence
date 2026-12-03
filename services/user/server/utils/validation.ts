// Server-side input rules. The UI enforces the same limits, but the API must not rely on it.
export const MIN_PASSWORD_LENGTH = 8
// Upper bound so a huge body cannot make scrypt burn CPU
export const MAX_PASSWORD_LENGTH = 128
export const MAX_EMAIL_LENGTH = 254
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Names are stored lowercased; letters, digits, '_' and '-' only (GitHub logins fit this too)
export const NAME_PATTERN = /^[a-z0-9_-]{4,39}$/

export function isValidPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= MIN_PASSWORD_LENGTH && value.length <= MAX_PASSWORD_LENGTH
}

// Returns the trimmed, lowercased email, or null if it is not a valid address.
export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const email = value.trim().toLowerCase()
  return email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email) ? email : null
}

// Returns the lowercased name, or null if it breaks the naming rules.
export function normalizeName(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const name = value.trim().toLowerCase()
  return NAME_PATTERN.test(name) ? name : null
}
