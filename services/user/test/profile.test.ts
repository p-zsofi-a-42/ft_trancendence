import { describe, expect, it } from 'vitest'
import { api, createFriends, createUser, currentCode, enableTotp, pool, staleCode, useCleanDatabase } from './helpers'

useCleanDatabase()

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('not really an image')])
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpeg data')])
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBP'), Buffer.from('data')])

const upload = (as: number, data: Buffer | string, filename = 'avatar.png', type = 'image/png', field = 'avatar') => {
  const form = new FormData()
  form.append(field, new Blob([data], { type }), filename)
  return api('/users/me/avatar', { as, raw: form })
}

describe('GET /users/me', () => {
  it('returns the profile of the user in the token', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await api('/users/me', { as: user.id })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      id: String(user.id),
      name: 'alice',
      email: 'alice@example.com',
      role: 'user',
      totpEnabled: false,
      hasPassword: true,
    })
  })

  it('never returns the password hash or the 2FA secret', async () => {
    const user = await createUser()
    await enableTotp(user.id)
    const res = await api('/users/me', { as: user.id })

    expect(Object.keys(res.body).sort()).toEqual(['email', 'hasPassword', 'id', 'name', 'role', 'totpEnabled'])
    expect(res.body.totpEnabled).toBe(true)
  })

  it('shows that an OAuth-only account has no password', async () => {
    await pool.query(`INSERT INTO users (name) VALUES ('octo')`)
    const res = await api('/users/me', { as: 1 })

    expect(res.body).toMatchObject({ name: 'octo', email: null, hasPassword: false })
  })
})

describe('PATCH /users/me', () => {
  it('renames the user, lowercasing and trimming the name', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await api('/users/me', { method: 'PATCH', as: user.id, body: { name: '  Alice2 ' } })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ id: String(user.id), name: 'alice2', email: 'alice@example.com' })
  })

  it('changes the email and leaves the name unchanged', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await api('/users/me', { method: 'PATCH', as: user.id, body: { email: 'new@example.com' } })

    expect(res.body).toMatchObject({ name: 'alice', email: 'new@example.com' })
  })

  it('does not change the role, whatever the body says', async () => {
    const user = await createUser()
    const res = await api('/users/me', { method: 'PATCH', as: user.id, body: { name: 'sneaky', role: 'admin', totpEnabled: true } })

    expect(res.status).toBe(200)
    const { rows } = await pool.query('SELECT role, totp_enabled FROM users WHERE id = $1', [user.id])
    expect(rows[0]).toEqual({ role: 'user', totp_enabled: false })
  })

  it('refuses a name that another user has, ignoring case', async () => {
    await createUser({ name: 'bobby' })
    const user = await createUser({ name: 'alice' })
    const res = await api('/users/me', { method: 'PATCH', as: user.id, body: { name: 'BOBBY' } })

    expect(res.status).toBe(409)
    expect(res.body.message).toBe('Username already taken')
  })

  it('refuses an email that another user has, ignoring case, and says it is the email', async () => {
    await createUser({ name: 'bobby', email: 'taken@example.com' })
    const user = await createUser({ name: 'alice' })
    const res = await api('/users/me', { method: 'PATCH', as: user.id, body: { email: 'Taken@Example.com' } })

    expect(res.status).toBe(409)
    expect(res.body.message).toBe('Email already taken')
  })

  it('accepts the name the user already has', async () => {
    const user = await createUser({ name: 'alice' })

    expect((await api('/users/me', { method: 'PATCH', as: user.id, body: { name: 'alice' } })).status).toBe(200)
  })

  it.each([
    ['an empty name', { name: '' }],
    ['a blank name', { name: '   ' }],
    ['a name with @', { name: 'a@bcd' }],
    ['a name that is not text', { name: 42 }],
    ['a name shorter than four characters', { name: 'abc' }],
    ['a name longer than 39 characters', { name: 'a'.repeat(40) }],
    ['a name with a space', { name: 'john doe' }],
    ['a name with a control character', { name: 'john\u0000doe' }],
    ['an invalid email', { email: 'nope' }],
    ['an email without a domain', { email: 'a@b' }],
    ['an email with spaces', { email: 'a b@c.de' }],
    ['an email longer than 254 characters', { email: `${'a'.repeat(250)}@b.co` }],
    ['an email that is not text', { email: 42 }],
  ])('rejects %s', async (_label, body) => {
    const user = await createUser({ name: 'alice' })
    const res = await api('/users/me', { method: 'PATCH', as: user.id, body })

    expect(res.status).toBe(400)
    const { rows } = await pool.query('SELECT name, email FROM users WHERE id = $1', [user.id])
    expect(rows[0]).toEqual({ name: 'alice', email: 'alice@example.com' })
  })

  it('rejects a request without anything to update', async () => {
    const user = await createUser()

    expect((await api('/users/me', { method: 'PATCH', as: user.id, body: {} })).status).toBe(400)
  })

  it('clears the email of an account without a password', async () => {
    await pool.query(`INSERT INTO users (name, email) VALUES ('octo', 'octo@example.com')`)
    const res = await api('/users/me', { method: 'PATCH', as: 1, body: { email: '' } })

    expect(res.status).toBe(200)
    expect(res.body.email).toBeNull()
  })

  // The database requires an email for password accounts, so clearing it is a client error, not a crash.
  it('refuses to clear the email of a password account with a client error', async () => {
    const user = await createUser()
    const res = await api('/users/me', { method: 'PATCH', as: user.id, body: { email: null } })

    expect(res.status).toBe(400)
    expect((await pool.query('SELECT email FROM users WHERE id = $1', [user.id])).rows[0].email).toBe(user.email)
  })

  // Registration and the password route store emails in lower case and login looks them up in lower case,
  // so this route must do the same or the user could no longer log in with the new email.
  it('stores the email in lower case so the user can still log in with it', async () => {
    const user = await createUser({ name: 'alice' })
    const patch = await api('/users/me', { method: 'PATCH', as: user.id, body: { email: '  Alice.New@Example.com ' } })
    const login = await api('/internal/login', { body: { login: 'Alice.New@Example.com', password: user.password } })

    expect(patch.body.email).toBe('alice.new@example.com')
    expect(login.status).toBe(200)
  })
})

describe('PATCH /users/me/password', () => {
  const change = (as: number, body: Record<string, unknown>) =>
    api('/users/me/password', { method: 'PATCH', as, body })

  it('changes the password so only the new one works', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await change(user.id, { currentPassword: user.password, newPassword: 'brandnewpass' })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ message: 'Password updated', email: 'alice@example.com' })
    expect((await api('/internal/login', { body: { login: 'alice', password: 'brandnewpass' } })).status).toBe(200)
    expect((await api('/internal/login', { body: { login: 'alice', password: user.password } })).status).toBe(401)
  })

  it('needs the current password', async () => {
    const user = await createUser()

    expect((await change(user.id, { newPassword: 'brandnewpass' })).status).toBe(400)
    expect((await change(user.id, { currentPassword: '', newPassword: 'brandnewpass' })).status).toBe(400)
  })

  it('refuses a wrong current password and keeps the old one', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await change(user.id, { currentPassword: 'not-it-at-all', newPassword: 'brandnewpass' })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Current password is incorrect')
    expect((await api('/internal/login', { body: { login: 'alice', password: user.password } })).status).toBe(200)
  })

  it.each([['short'], ['1234567'], [''], [12345678], [null]])('refuses the new password %j', async (newPassword) => {
    const user = await createUser()

    expect((await change(user.id, { currentPassword: user.password, newPassword })).status).toBe(400)
  })

  it('accepts a new password of exactly eight characters', async () => {
    const user = await createUser()

    expect((await change(user.id, { currentPassword: user.password, newPassword: '12345678' })).status).toBe(200)
  })

  it('lets an OAuth-only account set a password together with an email', async () => {
    await pool.query(`INSERT INTO users (name) VALUES ('octo')`)
    const res = await change(1, { newPassword: 'brandnewpass', email: ' Octo@Example.com ' })

    expect(res.status).toBe(200)
    expect(res.body.email).toBe('octo@example.com')
    expect((await api('/internal/login', { body: { login: 'octo', password: 'brandnewpass' } })).status).toBe(200)
  })

  it('needs an email from an OAuth-only account that has none', async () => {
    await pool.query(`INSERT INTO users (name) VALUES ('octo')`)

    expect((await change(1, { newPassword: 'brandnewpass' })).status).toBe(400)
    expect((await change(1, { newPassword: 'brandnewpass', email: 'nope' })).status).toBe(400)
    const { rows } = await pool.query('SELECT password_hash FROM users')
    expect(rows[0].password_hash).toBeNull()
  })

  it('refuses an email that another account uses', async () => {
    await createUser({ email: 'taken@example.com' })
    await pool.query(`INSERT INTO users (name) VALUES ('octo')`)

    expect((await change(2, { newPassword: 'brandnewpass', email: 'taken@example.com' })).status).toBe(409)
  })

  it('ignores the email in the request when the account has one', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await change(user.id, { currentPassword: user.password, newPassword: 'brandnewpass', email: 'other@example.com' })

    expect(res.body.email).toBe('alice@example.com')
  })

  describe('with 2FA enabled', () => {
    it('needs a valid code', async () => {
      const user = await createUser()
      const { secret } = await enableTotp(user.id)
      const body = { currentPassword: user.password, newPassword: 'brandnewpass' }

      expect((await change(user.id, body)).status).toBe(400)
      expect((await change(user.id, { ...body, totpCode: staleCode(secret) })).status).toBe(400)
      expect((await change(user.id, { ...body, totpCode: 'abcdef' })).status).toBe(400)
      expect((await change(user.id, { ...body, totpCode: currentCode(secret) })).status).toBe(200)
    })
  })
})

describe('DELETE /users/me', () => {
  const remove = (as: number, body: Record<string, unknown>) => api('/users/me', { method: 'DELETE', as, body })

  it('deletes the account when the password is right', async () => {
    const user = await createUser({ name: 'alice' })
    const res = await remove(user.id, { password: user.password })

    expect(res.status).toBe(200)
    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(0)
    expect((await api('/internal/login', { body: { login: 'alice', password: user.password } })).status).toBe(401)
  })

  it('removes friendships, blocks, conversations and messages of the user', async () => {
    const { a, b } = await createFriends()
    const chat = await api('/chats', { as: a.id, body: { id: String(b.id) } })
    await api(`/chats/${chat.body.id}/messages`, { as: a.id, body: { body: 'hi' } })
    const c = await createUser()
    await api('/blocks/block', { as: a.id, body: { id: String(c.id) } })
    await remove(a.id, { password: a.password })

    for (const table of ['friendships', 'blocks', 'conversations', 'messages']) {
      expect((await pool.query(`SELECT 1 FROM ${table}`)).rows, table).toHaveLength(0)
    }
    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(2)
  })

  it.each([
    ['no password', {}],
    ['an empty password', { password: '' }],
    ['a wrong password', { password: 'not-the-password' }],
    ['a password that is not text', { password: { $ne: '' } }],
  ])('keeps the account with %s', async (_label, body) => {
    const user = await createUser()

    expect((await remove(user.id, body)).status).toBe(400)
    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(1)
  })

  it('refuses an account without a password', async () => {
    await pool.query(`INSERT INTO users (name) VALUES ('octo')`)

    expect((await remove(1, { password: 'anything' })).status).toBe(400)
    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(1)
  })

  it('needs a valid authenticator code when 2FA is enabled', async () => {
    const user = await createUser()
    const { secret } = await enableTotp(user.id)

    expect((await remove(user.id, { password: user.password })).status).toBe(400)
    expect((await remove(user.id, { password: user.password, totpCode: staleCode(secret) })).status).toBe(400)
    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(1)
    expect((await remove(user.id, { password: user.password, totpCode: currentCode(secret) })).status).toBe(200)
  })

  it('keeps the last administrator', async () => {
    const admin = await createUser({ role: 'admin' })
    const res = await remove(admin.id, { password: admin.password })

    expect(res.status).toBe(409)
    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(1)
  })

  it('lets an administrator go when another one remains', async () => {
    const first = await createUser({ role: 'admin' })
    await createUser({ role: 'admin' })

    expect((await remove(first.id, { password: first.password })).status).toBe(200)
  })

  it('deletes the stored avatar file with the account', async () => {
    const user = await createUser()
    await upload(user.id, png)
    expect((await api(`/users/${user.id}/avatar`, { as: user.id })).status).toBe(200)
    await remove(user.id, { password: user.password })
    const other = await createUser()

    expect((await api(`/users/${user.id}/avatar`, { as: other.id })).status).toBe(404)
  })
})

describe('POST /users/search', () => {
  const search = (as: number, query: unknown) => api('/users/search', { as, body: { query } })
  const names = (res: { body: Array<{ name: string }> }) => res.body.map(u => u.name)

  it('finds users whose name starts with the term, ignoring case, ordered by name', async () => {
    const me = await createUser({ name: 'me' })
    for (const name of ['bob2', 'Bob1', 'carol', 'abob']) await createUser({ name })
    const res = await search(me.id, 'BOB')

    expect(names(res)).toEqual(['bob1', 'bob2'])
  })

  it('never lists the searching user', async () => {
    const me = await createUser({ name: 'bobby' })
    await createUser({ name: 'bob' })

    expect(names(await search(me.id, 'bob'))).toEqual(['bob'])
  })

  it('returns an empty list for an empty or blank term', async () => {
    const me = await createUser()

    expect((await search(me.id, '')).body).toEqual([])
    expect((await search(me.id, '   ')).body).toEqual([])
  })

  it.each([[undefined], [5], [null], [['a']]])('rejects the term %j', async (query) => {
    const me = await createUser()

    expect((await search(me.id, query)).status).toBe(400)
  })

  it.each([['%'], ['_'], ['a%'], ['\\']])('matches the wildcard character %j literally', async (term) => {
    const me = await createUser({ name: 'me' })
    await createUser({ name: 'alpha' })
    await createUser({ name: 'beta' })

    expect((await search(me.id, term)).body).toEqual([])
  })

  it('returns at most 20 users', async () => {
    const me = await createUser({ name: 'me' })
    for (let i = 10; i < 35; i++) await createUser({ name: `user${i}` })

    expect((await search(me.id, 'user')).body).toHaveLength(20)
  })

  it('shows the friendship status towards each user', async () => {
    const me = await createUser({ name: 'me' })
    const friend = await createUser({ name: 'f-friend' })
    const outgoing = await createUser({ name: 'f-outgoing' })
    const incoming = await createUser({ name: 'f-incoming' })
    await createUser({ name: 'f-none' })
    await api('/friends/add', { as: me.id, body: { id: String(friend.id) } })
    await api('/friends/accept', { as: friend.id, body: { id: String(me.id) } })
    await api('/friends/add', { as: me.id, body: { id: String(outgoing.id) } })
    await api('/friends/add', { as: incoming.id, body: { id: String(me.id) } })
    const res = await search(me.id, 'f-')

    expect(Object.fromEntries(res.body.map((u: any) => [u.name, u.friendship]))).toEqual({
      'f-friend': 'friends', 'f-incoming': 'incoming', 'f-none': 'none', 'f-outgoing': 'outgoing',
    })
  })

  it('hides users that blocked the searching user or were blocked by them', async () => {
    const me = await createUser({ name: 'me' })
    const blockedByMe = await createUser({ name: 'x-blocked-by-me' })
    const blockingMe = await createUser({ name: 'x-blocking-me' })
    await createUser({ name: 'x-visible' })
    await api('/blocks/block', { as: me.id, body: { id: String(blockedByMe.id) } })
    await api('/blocks/block', { as: blockingMe.id, body: { id: String(me.id) } })

    expect(names(await search(me.id, 'x-'))).toEqual(['x-visible'])
  })

  it('only returns the id, name and friendship status', async () => {
    const me = await createUser({ name: 'me' })
    await createUser({ name: 'other' })
    const [result] = (await search(me.id, 'oth')).body

    expect(Object.keys(result).sort()).toEqual(['friendship', 'id', 'name'])
  })

  it('is safe against SQL in the term', async () => {
    const me = await createUser()

    expect((await search(me.id, `'; DROP TABLE users; --`)).status).toBe(200)
    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(1)
  })
})

describe('avatars', () => {
  it('has no avatar before one was uploaded', async () => {
    const user = await createUser()
    const res = await api(`/users/${user.id}/avatar`, { as: user.id })

    expect(res.status).toBe(404)
  })

  it.each([
    ['PNG', png, 'image/png'],
    ['JPEG', jpeg, 'image/jpeg'],
    ['WebP', webp, 'image/webp'],
  ])('stores a %s and serves it to every logged-in user', async (_label, data, type) => {
    const user = await createUser()
    const viewer = await createUser()
    expect((await upload(user.id, data, 'file', 'application/octet-stream')).status).toBe(200)
    const res = await api(`/users/${user.id}/avatar`, { as: viewer.id })

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe(type)
    expect(res.headers.get('cache-control')).toBe('private, no-cache')
    expect(res.body).toBe(data.toString())
  })

  it('replaces the previous picture', async () => {
    const user = await createUser()
    await upload(user.id, png)
    await upload(user.id, jpeg, 'b.jpg', 'image/jpeg')
    const res = await api(`/users/${user.id}/avatar`, { as: user.id })

    expect(res.headers.get('content-type')).toBe('image/jpeg')
  })

  it('judges the file by its content, not by its name or declared type', async () => {
    const user = await createUser()
    const res = await upload(user.id, '<script>alert(1)</script>', 'avatar.png', 'image/png')

    expect(res.status).toBe(415)
    expect((await api(`/users/${user.id}/avatar`, { as: user.id })).status).toBe(404)
  })

  it('rejects a picture larger than 2 MB', async () => {
    const user = await createUser()
    const res = await upload(user.id, Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]))

    expect(res.status).toBe(413)
  })

  it('accepts a picture of exactly 2 MB', async () => {
    const user = await createUser()
    const res = await upload(user.id, Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024 - png.length)]))

    expect(res.status).toBe(200)
  })

  it('rejects an upload without the avatar field', async () => {
    const user = await createUser()

    expect((await upload(user.id, png, 'a.png', 'image/png', 'file')).status).toBe(400)
  })

  it('needs a token to upload', async () => {
    const form = new FormData()
    form.append('avatar', new Blob([png]), 'a.png')

    expect((await api('/users/me/avatar', { raw: form })).status).toBe(401)
  })

  it('needs a token to view', async () => {
    const user = await createUser()
    await upload(user.id, png)

    expect((await api(`/users/${user.id}/avatar`)).status).toBe(401)
  })

  it.each([['abc'], ['1.5'], ['-1'], ['1%20OR%201']])('rejects the user id %s', async (id) => {
    const user = await createUser()

    expect((await api(`/users/${id}/avatar`, { as: user.id })).status).toBe(400)
  })

  it('answers 404 for a user that does not exist', async () => {
    const user = await createUser()

    expect((await api('/users/999/avatar', { as: user.id })).status).toBe(404)
  })
})

describe('GET /users/:id', () => {
  it('shows a friend the public profile only', async () => {
    const { a, b } = await createFriends()
    const res = await api(`/users/${b.id}`, { as: a.id })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ id: String(b.id), name: b.name })
  })

  it('shows users their own profile', async () => {
    const user = await createUser({ name: 'alice' })

    expect((await api(`/users/${user.id}`, { as: user.id })).body).toEqual({ id: String(user.id), name: 'alice' })
  })

  it('answers 404 for a user that is not a friend, with a pending request, or does not exist', async () => {
    const alice = await createUser()
    const bob = await createUser()
    const carol = await createUser()
    await api('/friends/add', { as: alice.id, body: { id: String(carol.id) } })

    expect((await api(`/users/${bob.id}`, { as: alice.id })).status).toBe(404)
    expect((await api(`/users/${carol.id}`, { as: alice.id })).status).toBe(404)
    expect((await api('/users/999', { as: alice.id })).status).toBe(404)
  })

  it('answers 404 when either side has blocked the other', async () => {
    const { a, b } = await createFriends()
    await pool.query('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)', [b.id, a.id])

    expect((await api(`/users/${b.id}`, { as: a.id })).status).toBe(404)
    expect((await api(`/users/${a.id}`, { as: b.id })).status).toBe(404)
  })

  it('needs a token', async () => {
    const user = await createUser()

    expect((await api(`/users/${user.id}`)).status).toBe(401)
  })

  it.each([['abc'], ['1.5'], ['-1']])('rejects the user id %s', async (id) => {
    const user = await createUser()

    expect((await api(`/users/${id}`, { as: user.id })).status).toBe(400)
  })
})
