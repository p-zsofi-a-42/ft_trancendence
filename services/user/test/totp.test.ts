import * as OTPAuth from 'otpauth'
import { describe, expect, it } from 'vitest'
import { api, createUser, currentCode, enableTotp, pool, staleCode, useCleanDatabase } from './helpers'

useCleanDatabase()

const totpAt = (secret: string, timestamp: number) =>
  new OTPAuth.TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) }).generate({ timestamp })

const post = (path: string, as: number | undefined, body: unknown = path === 'setup' ? { password: 'password123' } : {}) =>
  api(`/internal/totp/${path}`, { as, body })

describe('POST /internal/totp/setup', () => {
  it('returns a secret and an otpauth URL for the authenticator app', async () => {
    const user = await createUser({ email: 'alice@example.com' })
    const res = await post('setup', user.id)

    expect(res.status).toBe(200)
    expect(res.body.secret).toMatch(/^[A-Z2-7]{32}$/)
    const url = new URL(res.body.otpauthUrl)
    expect(url.protocol).toBe('otpauth:')
    expect(url.searchParams.get('secret')).toBe(res.body.secret)
    expect(url.searchParams.get('issuer')).toBe('ft_transcendence')
    expect(decodeURIComponent(url.pathname)).toContain('alice@example.com')
  })

  it('keeps 2FA off until the first code was confirmed', async () => {
    const user = await createUser()
    await post('setup', user.id)
    const { rows } = await pool.query('SELECT totp_enabled, totp_secret FROM users')

    expect(rows[0].totp_enabled).toBe(false)
    expect(rows[0].totp_secret).toBeTruthy()
  })

  it('replaces an unconfirmed secret when setup is started again', async () => {
    const user = await createUser()
    const first = await post('setup', user.id)
    const second = await post('setup', user.id)

    expect(second.body.secret).not.toBe(first.body.secret)
    expect((await post('enable', user.id, { code: currentCode(first.body.secret) })).status).toBe(401)
    expect((await post('enable', user.id, { code: currentCode(second.body.secret) })).status).toBe(200)
  })

  it('does not run again while 2FA is enabled, so the secret cannot be replaced', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)
    const res = await post('setup', user.id)

    expect(res.status).toBe(409)
    const { rows } = await pool.query('SELECT totp_secret FROM users')
    expect(rows[0].totp_secret).toBe(secret)
  })

  // A stolen session must not be able to enrol its own authenticator (which would lock the owner out).
  describe('re-authentication', () => {
    it.each([
      ['no password', {}],
      ['an empty password', { password: '' }],
      ['a wrong password', { password: 'not-the-password' }],
      ['a password that is not text', { password: { $ne: '' } }],
    ])('refuses %s and creates no secret', async (_label, body) => {
      const user = await createUser()
      const res = await post('setup', user.id, body)

      expect(res.status).toBe(400)
      expect((await pool.query('SELECT totp_secret FROM users')).rows[0].totp_secret).toBeNull()
    })

    it('does not ask accounts without a password for one', async () => {
      await pool.query(`INSERT INTO users (name, email) VALUES ('octo', 'octo@example.com')`)

      expect((await post('setup', 1, {})).status).toBe(200)
    })

    it('locks setup after five wrong passwords, so the password cannot be guessed through it', async () => {
      const user = await createUser()
      for (let i = 0; i < 5; i++)
        expect((await post('setup', user.id, { password: 'wrong-password' })).status).toBe(400)

      expect((await post('setup', user.id, { password: user.password })).status).toBe(429)
    })
  })

  it('needs a token', async () => {
    expect((await post('setup', undefined)).status).toBe(401)
  })
})

describe('POST /internal/totp/enable', () => {
  it('turns 2FA on and returns eight recovery codes once', async () => {
    const user = await createUser()
    const { secret } = (await post('setup', user.id)).body
    const res = await post('enable', user.id, { code: currentCode(secret) })

    expect(res.status).toBe(200)
    expect(res.body.recoveryCodes).toHaveLength(8)
    for (const code of res.body.recoveryCodes) expect(code).toMatch(/^[0-9A-F]{5}-[0-9A-F]{5}$/)
    expect(new Set(res.body.recoveryCodes).size).toBe(8)
    const { rows } = await pool.query('SELECT totp_enabled FROM users')
    expect(rows[0].totp_enabled).toBe(true)
  })

  it('stores the recovery codes only as hashes', async () => {
    const user = await createUser()
    const { recoveryCodes } = await enableTotp(user.id)
    const { rows } = await pool.query('SELECT code_hash, used_at FROM totp_recovery_codes')

    expect(rows).toHaveLength(8)
    for (const row of rows) {
      expect(recoveryCodes).not.toContain(row.code_hash)
      expect(row.code_hash).toMatch(/^\$scrypt\$/)
      expect(row.used_at).toBeNull()
    }
  })

  it('refuses a wrong code and leaves 2FA off', async () => {
    const user = await createUser()
    const { secret } = (await post('setup', user.id)).body
    const res = await post('enable', user.id, { code: staleCode(secret) })

    expect(res.status).toBe(401)
    const { rows } = await pool.query('SELECT totp_enabled FROM users')
    expect(rows[0].totp_enabled).toBe(false)
    expect((await pool.query('SELECT 1 FROM totp_recovery_codes')).rows).toHaveLength(0)
  })

  it('needs a setup first', async () => {
    const user = await createUser()

    expect((await post('enable', user.id, { code: '123456' })).status).toBe(400)
  })

  it.each([[undefined], [''], [123456], [null], [['123456']]])('rejects the code %j', async (code) => {
    const user = await createUser()
    await post('setup', user.id)

    expect((await post('enable', user.id, { code })).status).toBe(400)
  })

  it('cannot be run twice', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)
    const res = await post('enable', user.id, { code: currentCode(secret) })

    expect(res.status).toBe(409)
    expect((await pool.query('SELECT 1 FROM totp_recovery_codes')).rows).toHaveLength(8)
  })

  it('needs a token', async () => {
    expect((await post('enable', undefined, { code: '123456' })).status).toBe(401)
  })
})

describe('POST /internal/totp/verify', () => {
  it('accepts the current code', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)

    expect((await post('verify', user.id, { code: currentCode(secret) })).status).toBe(200)
  })

  it('accepts a code only once, so a captured code cannot be replayed within its validity window', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)
    const code = currentCode(secret)

    expect((await post('verify', user.id, { code })).status).toBe(200)
    expect((await post('verify', user.id, { code })).status).toBe(401)
  })

  it('accepts a code that was used by another user, since each user has their own secret', async () => {
    const first = await createUser()
    const second = await createUser()
    const a = await enableTotp(first.id)
    const b = await enableTotp(second.id)
    await post('verify', first.id, { code: currentCode(a.secret) })

    expect((await post('verify', second.id, { code: currentCode(b.secret) })).status).toBe(200)
  })

  it('locks after five wrong codes, even for the right one, and reports how long to wait', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)
    for (let i = 0; i < 5; i++)
      expect((await post('verify', user.id, { code: '000000' })).status).toBe(401)

    const locked = await post('verify', user.id, { code: currentCode(secret) })
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('does not lock other users', async () => {
    const attacked = await createUser()
    const other = await createUser()
    await enableTotp(attacked.id)
    const { secret } = await enableTotp(other.id)
    for (let i = 0; i < 5; i++) await post('verify', attacked.id, { code: '000000' })

    expect((await post('verify', other.id, { code: currentCode(secret) })).status).toBe(200)
  })

  it('starts counting again after a correct code', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)
    for (let i = 0; i < 4; i++) await post('verify', user.id, { code: '000000' })
    expect((await post('verify', user.id, { code: currentCode(secret) })).status).toBe(200)

    for (let i = 0; i < 4; i++) expect((await post('verify', user.id, { code: '000000' })).status).toBe(401)
  })

  it('tolerates a clock that is one 30 second step off, but not more', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)
    const now = Date.now()

    expect((await post('verify', user.id, { code: totpAt(secret, now - 30_000) })).status).toBe(200)
    expect((await post('verify', user.id, { code: totpAt(secret, now + 30_000) })).status).toBe(200)
    expect((await post('verify', user.id, { code: totpAt(secret, now - 90_000) })).status).toBe(401)
  })

  it('refuses codes of other secrets and malformed codes', async () => {
    const user = await createUser()
    await enableTotp(user.id)
    const foreign = new OTPAuth.Secret({ size: 20 }).base32

    expect((await post('verify', user.id, { code: currentCode(foreign) })).status).toBe(401)
    expect((await post('verify', user.id, { code: 'abcdef' })).status).toBe(401)
    expect((await post('verify', user.id, { code: '12345' })).status).toBe(401)
  })

  it('does not accept a recovery code as a TOTP code', async () => {
    const user = await createUser()
    const { recoveryCodes } = await enableTotp(user.id)

    expect((await post('verify', user.id, { code: recoveryCodes[0] })).status).toBe(401)
  })

  it('answers 409 when 2FA is not enabled, even with a code for a pending setup', async () => {
    const user = await createUser()
    const { secret } = (await post('setup', user.id)).body

    expect((await post('verify', user.id, { code: currentCode(secret) })).status).toBe(409)
  })

  it.each([[undefined], [''], [123456], [null]])('rejects the code %j', async (code) => {
    const user = await createUser()
    await enableTotp(user.id)

    expect((await post('verify', user.id, { code })).status).toBe(400)
  })

  it('needs a token', async () => {
    expect((await post('verify', undefined, { code: '123456' })).status).toBe(401)
  })
})

describe('POST /internal/totp/recovery-code/consume', () => {
  const consume = (as: number | undefined, code: unknown) => post('recovery-code/consume', as, { code })

  it('accepts a recovery code once', async () => {
    const user = await createUser()
    const { recoveryCodes } = await enableTotp(user.id)

    expect((await consume(user.id, recoveryCodes[0])).status).toBe(200)
    const second = await consume(user.id, recoveryCodes[0])
    expect(second.status).toBe(401)
    const { rows } = await pool.query('SELECT count(*)::int AS used FROM totp_recovery_codes WHERE used_at IS NOT NULL')
    expect(rows[0].used).toBe(1)
  })

  it('accepts every one of the eight codes, each only once', async () => {
    const user = await createUser()
    const { recoveryCodes } = await enableTotp(user.id)

    for (const code of recoveryCodes) expect((await consume(user.id, code)).status).toBe(200)
    expect((await consume(user.id, recoveryCodes[0])).status).toBe(401)
    expect((await pool.query('SELECT count(*)::int AS used FROM totp_recovery_codes WHERE used_at IS NOT NULL')).rows[0].used).toBe(8)
  })

  it('lets only one of several simultaneous requests with the same code win', async () => {
    const user = await createUser()
    const { recoveryCodes } = await enableTotp(user.id)
    const results = await Promise.all(Array.from({ length: 4 }, () => consume(user.id, recoveryCodes[0])))

    expect(results.filter(r => r.status === 200)).toHaveLength(1)
    expect(results.filter(r => r.status === 401)).toHaveLength(3)
  })

  it('locks after five wrong codes, even for a valid one', async () => {
    const user = await createUser()
    const { recoveryCodes } = await enableTotp(user.id)
    for (let i = 0; i < 5; i++)
      expect((await consume(user.id, 'AAAAA-BBBBB')).status).toBe(401)

    const locked = await consume(user.id, recoveryCodes[0])
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('shares the counter with TOTP codes, so the two cannot be guessed side by side', async () => {
    const user = await createUser()
    const { secret, recoveryCodes } = await enableTotp(user.id)
    for (let i = 0; i < 3; i++) await post('verify', user.id, { code: staleCode(secret) })
    for (let i = 0; i < 2; i++) await consume(user.id, 'AAAAA-BBBBB')

    expect((await consume(user.id, recoveryCodes[0])).status).toBe(429)
    expect((await post('verify', user.id, { code: currentCode(secret) })).status).toBe(429)
  })

  it('refuses a code that is far longer than any recovery code', async () => {
    const user = await createUser()
    await enableTotp(user.id)

    expect((await consume(user.id, 'A'.repeat(1000))).status).toBe(400)
  })

  it('refuses unknown codes', async () => {
    const user = await createUser()
    await enableTotp(user.id)

    expect((await consume(user.id, 'AAAAA-BBBBB')).status).toBe(401)
    expect((await consume(user.id, 'x')).status).toBe(401)
  })

  it('does not accept the recovery codes of another user', async () => {
    const owner = await createUser()
    const other = await createUser()
    const { recoveryCodes } = await enableTotp(owner.id)
    await enableTotp(other.id)

    expect((await consume(other.id, recoveryCodes[0])).status).toBe(401)
    expect((await consume(owner.id, recoveryCodes[0])).status).toBe(200)
  })

  it('answers 409 when 2FA is not enabled', async () => {
    const user = await createUser()

    expect((await consume(user.id, 'AAAAA-BBBBB')).status).toBe(409)
  })

  it.each([[undefined], [''], [12345], [null]])('rejects the code %j', async (code) => {
    const user = await createUser()
    await enableTotp(user.id)

    expect((await consume(user.id, code)).status).toBe(400)
  })

  it('needs a token', async () => {
    expect((await consume(undefined, 'AAAAA-BBBBB')).status).toBe(401)
  })
})

describe('POST /internal/totp/disable', () => {
  // Turning 2FA off needs the password (when the account has one) and a current code or a recovery code,
  // so a stolen session alone cannot remove the second factor.
  const enabledUser = async (overrides: Parameters<typeof createUser>[0] = {}) => {
    const user = await createUser(overrides)
    return { user, ...(await enableTotp(user.id, user.password)) }
  }
  const disable = (user: { id: number; password: string }, secret: string) =>
    post('disable', user.id, { password: user.password, code: currentCode(secret) })
  const totpState = async () => (await pool.query('SELECT totp_enabled, totp_secret FROM users ORDER BY id')).rows

  it('turns 2FA off and deletes the secret and every recovery code', async () => {
    const { user, secret } = await enabledUser()
    const res = await disable(user, secret)

    expect(res.status).toBe(200)
    expect((await totpState())[0]).toEqual({ totp_enabled: false, totp_secret: null })
    expect((await pool.query('SELECT 1 FROM totp_recovery_codes')).rows).toHaveLength(0)
  })

  it('accepts a recovery code instead of an authenticator code, and uses it up', async () => {
    const { user, recoveryCodes } = await enabledUser()
    const res = await post('disable', user.id, { password: user.password, code: recoveryCodes[0] })

    expect(res.status).toBe(200)
    expect((await totpState())[0].totp_enabled).toBe(false)
  })

  it('lets the user log in with the password alone again', async () => {
    const { user, secret } = await enabledUser({ name: 'alice' })
    expect((await api('/internal/login', { body: { login: 'alice', password: user.password } })).body.totpRequired).toBe(true)
    await disable(user, secret)

    expect((await api('/internal/login', { body: { login: 'alice', password: user.password } })).body.totpRequired).toBe(false)
  })

  it('allows a fresh setup afterwards', async () => {
    const { user, secret } = await enabledUser()
    await disable(user, secret)
    const second = await enableTotp(user.id)

    expect(second.secret).not.toBe(secret)
  })

  describe('re-authentication', () => {
    it('refuses a request with neither password nor code, and leaves 2FA on', async () => {
      const { user } = await enabledUser()

      expect((await post('disable', user.id, {})).status).toBe(400)
      expect((await post('disable', user.id)).status).toBe(400)
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it('refuses a correct code without the password', async () => {
      const { user, secret } = await enabledUser()

      expect((await post('disable', user.id, { code: currentCode(secret) })).status).toBe(400)
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it('refuses a wrong password even with a correct code', async () => {
      const { user, secret } = await enabledUser()
      const res = await post('disable', user.id, { password: 'not-the-password', code: currentCode(secret) })

      expect(res.status).toBe(400)
      expect(res.body.message).toBe('Password is incorrect')
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it('refuses the right password without a code', async () => {
      const { user } = await enabledUser()

      expect((await post('disable', user.id, { password: user.password })).status).toBe(400)
      expect((await post('disable', user.id, { password: user.password, code: '' })).status).toBe(400)
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it.each([['an old code', staleCode], ['a code of another secret', () => '123456']])('refuses %s', async (_label, makeCode) => {
      const { user, secret } = await enabledUser()
      const res = await post('disable', user.id, { password: user.password, code: makeCode(secret) })

      expect(res.status).toBe(400)
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it('refuses a recovery code that was already used', async () => {
      const { user, recoveryCodes } = await enabledUser()
      await post('recovery-code/consume', user.id, { code: recoveryCodes[0] })
      const res = await post('disable', user.id, { password: user.password, code: recoveryCodes[0] })

      expect(res.status).toBe(400)
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it('refuses values that are not text', async () => {
      const { user, secret } = await enabledUser()

      expect((await post('disable', user.id, { password: { $ne: '' }, code: currentCode(secret) })).status).toBe(400)
      expect((await post('disable', user.id, { password: user.password, code: { $ne: '' } })).status).toBe(400)
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it('locks after five failed attempts, even for the right password and code', async () => {
      const { user, secret } = await enabledUser()
      for (let i = 0; i < 5; i++)
        expect((await post('disable', user.id, { password: 'wrong-password', code: '000000' })).status).toBe(400)

      expect((await disable(user, secret)).status).toBe(429)
      expect((await totpState())[0].totp_enabled).toBe(true)
    })

    it('does not ask accounts without a password for one, but still needs a code', async () => {
      await pool.query(`INSERT INTO users (name, email) VALUES ('octo', 'octo@example.com')`)
      const { secret } = await enableTotp(1)

      expect((await post('disable', 1, {})).status).toBe(400)
      expect((await post('disable', 1, { code: currentCode(secret) })).status).toBe(200)
    })
  })

  it('answers 409 when 2FA is not enabled', async () => {
    const user = await createUser()

    expect((await post('disable', user.id, { password: user.password, code: '123456' })).status).toBe(409)
  })

  it('only affects the user in the token', async () => {
    const { user, secret } = await enabledUser()
    await enabledUser()
    await disable(user, secret)

    expect((await totpState()).map(r => r.totp_enabled)).toEqual([false, true])
  })

  it('needs a token', async () => {
    expect((await post('disable', undefined)).status).toBe(401)
  })
})
