import { describe, expect, it } from 'vitest'
import { api, createUser, enableTotp, pool, useCleanDatabase } from './helpers'

useCleanDatabase()

const players = (as: number | undefined, userIds: unknown) => api('/users/players', { as, body: { userIds } })

describe('POST /users/players', () => {
  it('returns only the id and the name of each user, never credentials or the email', async () => {
    const alice = await createUser({ name: 'alice', password: 'password123' })
    await enableTotp(alice.id)
    const bob = await createUser({ name: 'bobby' })
    const res = await players(bob.id, [alice.id, bob.id])

    expect(res.status).toBe(200)
    expect(res.body).toEqual(expect.arrayContaining([
      { id: alice.id, name: 'alice' },
      { id: bob.id, name: 'bobby' },
    ]))
    for (const row of res.body) expect(Object.keys(row).sort()).toEqual(['id', 'name'])
    const text = JSON.stringify(res.body)
    expect(text).not.toMatch(/scrypt|password|totp|@example\.com/i)
  })

  it('leaves out ids that do not exist', async () => {
    const alice = await createUser({ name: 'alice' })

    expect((await players(alice.id, [alice.id, 9999])).body).toEqual([{ id: alice.id, name: 'alice' }])
  })

  it('answers an empty list for an empty request', async () => {
    const alice = await createUser()

    expect((await players(alice.id, [])).body).toEqual([])
  })

  it('needs a token', async () => {
    const alice = await createUser()
    const res = await players(undefined, [alice.id])

    expect(res.status).toBe(401)
    expect(JSON.stringify(res.body)).not.toMatch(/scrypt|password|totp/i)
  })

  it.each([
    ['no list', undefined],
    ['a string', '1,2'],
    ['an object', { 0: 1 }],
    ['ids as text', ['1']],
    ['a fraction', [1.5]],
    ['zero', [0]],
    ['a negative id', [-1]],
    ['null', [null]],
    ['a nested list', [[1]]],
    ['an id beyond the safe integer range', [2 ** 60]],
    ['more than 50 ids', Array.from({ length: 51 }, (_, i) => i + 1)],
  ])('rejects %s', async (_label, userIds) => {
    const alice = await createUser()

    expect((await players(alice.id, userIds)).status).toBe(400)
  })

  it('accepts exactly 50 ids', async () => {
    const alice = await createUser()

    expect((await players(alice.id, Array.from({ length: 50 }, (_, i) => i + 1))).status).toBe(200)
  })
})

describe('email uniqueness in the database', () => {
  it('rejects an email that differs from an existing one only in case', async () => {
    await pool.query(`INSERT INTO users (name, email) VALUES ('first', 'Same@Example.com')`)

    await expect(pool.query(`INSERT INTO users (name, email) VALUES ('second', 'same@example.com')`))
      .rejects.toMatchObject({ code: '23505' })
  })

  it('still allows any number of users without an email', async () => {
    await pool.query(`INSERT INTO users (name) VALUES ('first'), ('second')`)

    expect((await pool.query('SELECT id FROM users')).rows).toHaveLength(2)
  })
})
