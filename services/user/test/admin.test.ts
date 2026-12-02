import { describe, expect, it } from 'vitest'
import { api, createUser, enableTotp, pool, useCleanDatabase } from './helpers'

useCleanDatabase()

const list = (as: number, query = '') => api(`/admin/users${query}`, { as })
const names = (res: { body: { items: Array<{ name: string }> } }) => res.body.items.map(u => u.name)

describe('access control', () => {
  const routes = (id: number) => [
    ['GET', '/admin/users', undefined],
    ['GET', `/admin/users/${id}`, undefined],
    ['PATCH', `/admin/users/${id}`, { name: 'changed' }],
    ['DELETE', `/admin/users/${id}`, undefined],
  ] as const

  it('turns away requests without a token', async () => {
    const target = await createUser()

    for (const [method, path, body] of routes(target.id)) {
      expect((await api(path, { method, body })).status, `${method} ${path}`).toBe(401)
    }
  })

  it('turns away users who are not admins and changes nothing', async () => {
    const user = await createUser()
    const target = await createUser({ name: 'target' })

    for (const [method, path, body] of routes(target.id)) {
      expect((await api(path, { method, body, as: user.id })).status, `${method} ${path}`).toBe(403)
    }
    const { rows } = await pool.query('SELECT name FROM users WHERE id = $1', [target.id])
    expect(rows).toEqual([{ name: 'target' }])
  })

  it('does not let a user make themselves admin through the admin routes', async () => {
    const user = await createUser()
    const res = await api(`/admin/users/${user.id}`, { method: 'PATCH', as: user.id, body: { role: 'admin' } })

    expect(res.status).toBe(403)
    expect((await pool.query('SELECT role FROM users')).rows[0].role).toBe('user')
  })

  it('uses the current role of the user, not a role claimed by the token', async () => {
    const user = await createUser()
    const admin = await createUser({ role: 'admin' })
    await pool.query(`UPDATE users SET role = 'user' WHERE id = $1`, [admin.id])

    expect((await list(admin.id)).status).toBe(403)
    expect((await list(user.id)).status).toBe(403)
  })
})

describe('GET /admin/users', () => {
  it('lists the users with their public details', async () => {
    const admin = await createUser({ name: 'root', role: 'admin' })
    const user = await createUser({ name: 'alice' })
    await enableTotp(user.id)
    const res = await list(admin.id)

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ total: 2, page: 1, pageSize: 10 })
    expect(res.body.items).toEqual([
      { id: admin.id, name: 'root', email: 'root@example.com', role: 'admin', createdAt: expect.any(String), totpEnabled: false },
      { id: user.id, name: 'alice', email: 'alice@example.com', role: 'user', createdAt: expect.any(String), totpEnabled: true },
    ])
  })

  it('never includes password hashes or 2FA secrets', async () => {
    const admin = await createUser({ role: 'admin' })
    await enableTotp((await createUser()).id)
    const text = JSON.stringify((await list(admin.id)).body)

    expect(text).not.toContain('scrypt')
    expect(text).not.toMatch(/password|secret/i)
  })

  describe('pagination', () => {
    async function adminWithUsers(count: number) {
      const admin = await createUser({ name: 'admin', role: 'admin' })
      for (let i = 1; i <= count; i++) await createUser({ name: `user${String(i).padStart(2, '0')}` })
      return admin
    }

    it('returns pages of ten by default and counts all users', async () => {
      const admin = await adminWithUsers(24)
      const first = await list(admin.id)

      expect(first.body.items).toHaveLength(10)
      expect(first.body.total).toBe(25)
      expect((await list(admin.id, '?page=3')).body.items).toHaveLength(5)
    })

    it('returns pages that do not overlap and cover every user', async () => {
      const admin = await adminWithUsers(24)
      const seen: string[] = []
      for (const page of [1, 2, 3]) seen.push(...names(await list(admin.id, `?page=${page}`)))

      expect(new Set(seen).size).toBe(25)
    })

    it('uses the requested page size', async () => {
      const admin = await adminWithUsers(24)

      expect((await list(admin.id, '?pageSize=20')).body.items).toHaveLength(20)
      expect((await list(admin.id, '?pageSize=20')).body.pageSize).toBe(20)
    })

    it('returns an empty list for a page past the end', async () => {
      const admin = await adminWithUsers(3)
      const res = await list(admin.id, '?page=9')

      expect(res.body.items).toEqual([])
      expect(res.body.total).toBe(4)
    })

    it('accepts a page size of 100 and rejects 101', async () => {
      const admin = await adminWithUsers(1)

      expect((await list(admin.id, '?pageSize=100')).status).toBe(200)
      expect((await list(admin.id, '?pageSize=101')).status).toBe(400)
    })

    it.each([['?page=0'], ['?page=-1'], ['?page=abc'], ['?page=1.5'], ['?pageSize=0'], ['?pageSize=x']])('rejects %s', async (query) => {
      const admin = await adminWithUsers(1)

      expect((await list(admin.id, query)).status).toBe(400)
    })

    it('uses the defaults for empty parameters', async () => {
      const admin = await adminWithUsers(1)

      expect((await list(admin.id, '?page=&pageSize=&q=&role=')).body).toMatchObject({ page: 1, pageSize: 10, total: 2 })
    })
  })

  describe('filters', () => {
    async function setup() {
      const admin = await createUser({ name: 'root', role: 'admin' })
      await createUser({ name: 'alice' })
      await createUser({ name: 'alicia' })
      const bob = await createUser({ name: 'bob' })
      await enableTotp(bob.id)
      await createUser({ name: 'a_c' })
      return admin
    }

    it('searches the name anywhere, ignoring case', async () => {
      const admin = await setup()

      expect(names(await list(admin.id, '?q=LIC'))).toEqual(['alice', 'alicia'])
    })

    it('matches % and _ in the search literally', async () => {
      const admin = await setup()

      expect(names(await list(admin.id, '?q=a_c'))).toEqual(['a_c'])
      expect(names(await list(admin.id, '?q=%25'))).toEqual([])
      expect(names(await list(admin.id, '?q=_'))).toEqual(['a_c'])
    })

    it('filters by role', async () => {
      const admin = await setup()

      expect(names(await list(admin.id, '?role=admin'))).toEqual(['root'])
      expect((await list(admin.id, '?role=user')).body.total).toBe(4)
    })

    it('filters by 2FA status', async () => {
      const admin = await setup()

      expect(names(await list(admin.id, '?totpEnabled=true'))).toEqual(['bob'])
      expect((await list(admin.id, '?totpEnabled=false')).body.total).toBe(4)
    })

    it('combines filters', async () => {
      const admin = await setup()

      expect(names(await list(admin.id, '?q=ali&role=user&totpEnabled=false'))).toEqual(['alice', 'alicia'])
      expect(names(await list(admin.id, '?q=ali&role=admin'))).toEqual([])
    })

    it('filters by creation date, including the whole last day', async () => {
      const admin = await setup()
      await pool.query(`UPDATE users SET created_at = '2026-01-10T23:59:00Z' WHERE name = 'alice'`)
      await pool.query(`UPDATE users SET created_at = '2026-01-11T00:00:00Z' WHERE name = 'alicia'`)
      await pool.query(`UPDATE users SET created_at = '2025-12-31T12:00:00Z' WHERE name = 'bob'`)

      expect(names(await list(admin.id, '?createdFrom=2026-01-10&createdTo=2026-01-10'))).toEqual(['alice'])
      expect(names(await list(admin.id, '?createdFrom=2026-01-11&createdTo=2026-01-11'))).toEqual(['alicia'])
      expect(names(await list(admin.id, '?createdTo=2025-12-31'))).toEqual(['bob'])
    })

    it.each([
      ['?role=superadmin'], ['?totpEnabled=yes'], ['?createdFrom=yesterday'], ['?createdFrom=2026-13-45'],
      ['?createdTo=2026-1-1'], [`?q=${'x'.repeat(101)}`],
    ])('rejects %s', async (query) => {
      const admin = await setup()

      expect((await list(admin.id, query)).status).toBe(400)
    })

    it('accepts a search term of 100 characters', async () => {
      const admin = await setup()

      expect((await list(admin.id, `?q=${'x'.repeat(100)}`)).status).toBe(200)
    })

    it('is safe against SQL in the search term', async () => {
      const admin = await setup()

      expect((await list(admin.id, `?q=${encodeURIComponent(`'; DROP TABLE users; --`)}`)).status).toBe(200)
      expect((await pool.query('SELECT 1 FROM users')).rows.length).toBeGreaterThan(0)
    })
  })

  describe('sorting', () => {
    it('sorts by id ascending by default', async () => {
      const admin = await createUser({ name: 'zed', role: 'admin' })
      await createUser({ name: 'amy' })

      expect(names(await list(admin.id))).toEqual(['zed', 'amy'])
    })

    it.each([
      ['name', 'asc', ['amy', 'bob', 'zed']],
      ['name', 'desc', ['zed', 'bob', 'amy']],
      ['email', 'asc', ['amy', 'bob', 'zed']],
      ['id', 'desc', ['bob', 'amy', 'zed']],
    ])('sorts by %s %s', async (sort, order, expected) => {
      const admin = await createUser({ name: 'zed', role: 'admin' })
      await createUser({ name: 'amy' })
      await createUser({ name: 'bob' })

      expect(names(await list(admin.id, `?sort=${sort}&order=${order}`))).toEqual(expected)
    })

    it('sorts by role and creation time', async () => {
      const admin = await createUser({ name: 'root', role: 'admin' })
      await createUser({ name: 'amy' })
      await pool.query(`UPDATE users SET created_at = '2020-01-01' WHERE name = 'amy'`)

      expect(names(await list(admin.id, '?sort=role&order=asc'))).toEqual(['root', 'amy'])
      expect(names(await list(admin.id, '?sort=role&order=desc'))).toEqual(['amy', 'root'])
      expect(names(await list(admin.id, '?sort=createdAt'))).toEqual(['amy', 'root'])
    })

    it.each([
      ['?sort=password_hash'], ['?sort=totpSecret'], ['?sort=id;DROP TABLE users'], ['?sort=name&order=sideways'], ['?order=1'],
    ])('rejects %s', async (query) => {
      const admin = await createUser({ role: 'admin' })

      expect((await list(admin.id, query)).status).toBe(400)
    })
  })
})

describe('GET /admin/users/:id', () => {
  it('returns the user', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser({ name: 'alice' })
    const res = await api(`/admin/users/${user.id}`, { as: admin.id })

    expect(res.body).toEqual({
      id: user.id, name: 'alice', email: 'alice@example.com', role: 'user', createdAt: expect.any(String), totpEnabled: false,
    })
  })

  it('answers 404 for an unknown user', async () => {
    const admin = await createUser({ role: 'admin' })

    expect((await api('/admin/users/9999', { as: admin.id })).status).toBe(404)
  })

  it.each([['abc'], ['0'], ['-1'], ['1.5'], ['1e3'], ['99999999999999999999']])('rejects the id %s', async (id) => {
    const admin = await createUser({ role: 'admin' })

    expect((await api(`/admin/users/${id}`, { as: admin.id })).status).toBe(400)
  })
})

describe('PATCH /admin/users/:id', () => {
  const patch = (as: number, id: number | string, body: unknown) => api(`/admin/users/${id}`, { method: 'PATCH', as, body })

  it('changes name, email and role', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser({ name: 'alice' })
    const res = await patch(admin.id, user.id, { name: ' Alice2 ', email: 'new@example.com', role: 'admin' })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ id: user.id, name: 'alice2', email: 'new@example.com', role: 'admin' })
  })

  it('changes only what was sent', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser({ name: 'alice' })
    await patch(admin.id, user.id, { role: 'admin' })

    expect((await pool.query('SELECT name, email FROM users WHERE id = $1', [user.id])).rows[0]).toEqual({
      name: 'alice', email: 'alice@example.com',
    })
  })

  it('clears the email of a user when asked to', async () => {
    const admin = await createUser({ role: 'admin' })
    await pool.query(`INSERT INTO users (name, email) VALUES ('octo', 'octo@example.com')`)
    const res = await patch(admin.id, 2, { email: null })

    expect(res.body.email).toBeNull()
  })

  it('ignores fields it does not manage and refuses a request with nothing else', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser()
    const res = await patch(admin.id, user.id, { passwordHash: 'x', totpEnabled: true, id: 99 })

    expect(res.status).toBe(400)
    const { rows } = await pool.query('SELECT password_hash, totp_enabled FROM users WHERE id = $1', [user.id])
    expect(rows[0].password_hash).not.toBe('x')
    expect(rows[0].totp_enabled).toBe(false)
  })

  it.each([
    ['an empty name', { name: '' }],
    ['a name with @', { name: 'a@bcd' }],
    ['a name shorter than four characters', { name: 'abc' }],
    ['a name longer than 39 characters', { name: 'x'.repeat(40) }],
    ['a name with a space', { name: 'john doe' }],
    ['a name that is not text', { name: 5 }],
    ['an invalid email', { email: 'nope' }],
    ['an email that is too long', { email: `${'x'.repeat(251)}@b.cd` }],
    ['an unknown role', { role: 'superadmin' }],
    ['a role that is not text', { role: true }],
  ])('rejects %s', async (_label, body) => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser({ name: 'alice' })

    expect((await patch(admin.id, user.id, body)).status).toBe(400)
    expect((await pool.query('SELECT name, role FROM users WHERE id = $1', [user.id])).rows[0]).toEqual({ name: 'alice', role: 'user' })
  })

  it('accepts a name of exactly 39 characters', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser()

    expect((await patch(admin.id, user.id, { name: 'x'.repeat(39) })).status).toBe(200)
  })

  it('stores the email in lower case', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser()
    const res = await patch(admin.id, user.id, { email: ' New.Mail@Example.com ' })

    expect(res.body.email).toBe('new.mail@example.com')
  })

  it('refuses to clear the email of a password account with a client error', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser()

    expect((await patch(admin.id, user.id, { email: null })).status).toBe(400)
  })

  it('refuses an email that another user has, ignoring case', async () => {
    const admin = await createUser({ role: 'admin' })
    await createUser({ email: 'taken@example.com' })
    const user = await createUser()

    expect((await patch(admin.id, user.id, { email: 'TAKEN@example.com' })).status).toBe(409)
  })

  it('refuses a name that another user has', async () => {
    const admin = await createUser({ role: 'admin' })
    await createUser({ name: 'bobby' })
    const user = await createUser({ name: 'alice' })

    expect((await patch(admin.id, user.id, { name: 'BOBBY' })).status).toBe(409)
  })

  it('answers 404 for an unknown user', async () => {
    const admin = await createUser({ role: 'admin' })

    expect((await patch(admin.id, 9999, { name: 'xxxx' })).status).toBe(404)
  })

  it('does not let an admin demote themselves', async () => {
    const admin = await createUser({ role: 'admin' })
    const res = await patch(admin.id, admin.id, { role: 'user' })

    expect(res.status).toBe(409)
    expect((await pool.query('SELECT role FROM users WHERE id = $1', [admin.id])).rows[0].role).toBe('admin')
  })

  it('lets an admin demote another admin', async () => {
    const first = await createUser({ role: 'admin' })
    const second = await createUser({ role: 'admin' })

    expect((await patch(first.id, second.id, { role: 'user' })).status).toBe(200)
  })

  it('lets an admin change their own name while staying admin', async () => {
    const admin = await createUser({ role: 'admin' })

    expect((await patch(admin.id, admin.id, { name: 'renamed', role: 'admin' })).status).toBe(200)
  })

  it('rejects an invalid user id', async () => {
    const admin = await createUser({ role: 'admin' })

    expect((await patch(admin.id, 'abc', { name: 'x' })).status).toBe(400)
  })

  it('never returns credentials', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser()
    const res = await patch(admin.id, user.id, { name: 'renamed' })

    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role', 'totpEnabled'])
  })
})

describe('DELETE /admin/users/:id', () => {
  const remove = (as: number, id: number | string) => api(`/admin/users/${id}`, { method: 'DELETE', as })

  it('deletes the user and everything that belongs to them', async () => {
    const admin = await createUser({ role: 'admin' })
    const user = await createUser()
    const friend = await createUser()
    await api('/friends/add', { as: user.id, body: { id: String(friend.id) } })
    await api('/friends/accept', { as: friend.id, body: { id: String(user.id) } })
    await enableTotp(user.id)
    const res = await remove(admin.id, user.id)

    expect(res.body).toEqual({ success: true })
    expect((await pool.query('SELECT id FROM users WHERE id = $1', [user.id])).rows).toHaveLength(0)
    for (const table of ['friendships', 'totp_recovery_codes']) {
      expect((await pool.query(`SELECT 1 FROM ${table}`)).rows, table).toHaveLength(0)
    }
  })

  it('does not let an admin delete their own account', async () => {
    const admin = await createUser({ role: 'admin' })
    await createUser({ role: 'admin' })

    expect((await remove(admin.id, admin.id)).status).toBe(409)
    expect((await pool.query('SELECT 1 FROM users')).rows).toHaveLength(2)
  })

  it('lets an admin delete another admin while one remains', async () => {
    const first = await createUser({ role: 'admin' })
    const second = await createUser({ role: 'admin' })

    expect((await remove(first.id, second.id)).status).toBe(200)
    expect((await remove(first.id, first.id)).status).toBe(409)
  })

  it('answers 404 for an unknown user', async () => {
    const admin = await createUser({ role: 'admin' })

    expect((await remove(admin.id, 9999)).status).toBe(404)
  })

  it.each([['abc'], ['0'], ['-5'], ['1.5']])('rejects the id %s', async (id) => {
    const admin = await createUser({ role: 'admin' })

    expect((await remove(admin.id, id)).status).toBe(400)
  })
})
