import { describe, expect, it } from 'vitest'
import { api, createFriends, createUser, useCleanDatabase } from './helpers'

useCleanDatabase()

const id = (user: { id: number }) => String(user.id)
const add = (from: { id: number }, to: { id: number }) => api('/friends/add', { as: from.id, body: { id: id(to) } })
const accept = (who: { id: number }, from: { id: number }) => api('/friends/accept', { as: who.id, body: { id: id(from) } })
const seen = (user: { id: number }) => api('/social/seen', { as: user.id, method: 'POST' })
const unseen = async (user: { id: number }) => (await api('/social/activity', { as: user.id })).body

describe('GET /social/activity', () => {
  it('starts without anything unseen', async () => {
    const alice = await createUser()

    const res = await api('/social/activity', { as: alice.id })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ unseen: 0 })
  })

  it('counts a friend request for the one who received it only', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)

    expect(await unseen(bob)).toEqual({ unseen: 1 })
    expect(await unseen(alice)).toEqual({ unseen: 0 })
  })

  it('counts an accepted request for the one who sent it only', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    await seen(bob)
    await accept(bob, alice)

    expect(await unseen(alice)).toEqual({ unseen: 1 })
    expect(await unseen(bob)).toEqual({ unseen: 0 })
  })

  it('counts every new event', async () => {
    const bob = await createUser()
    await add(await createUser(), bob)
    await add(await createUser(), bob)

    expect(await unseen(bob)).toEqual({ unseen: 2 })
  })

  it('ignores a repeated request and a failed accept', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    await add(alice, bob)
    await accept(alice, bob)

    expect(await unseen(bob)).toEqual({ unseen: 1 })
    expect(await unseen(alice)).toEqual({ unseen: 0 })
  })

  it('does not count removing a friend', async () => {
    const { a, b } = await createFriends()
    await seen(a)
    await api('/friends/remove', { as: b.id, body: { id: id(a) } })

    expect(await unseen(a)).toEqual({ unseen: 0 })
  })

  it('requires a user', async () => {
    expect((await api('/social/activity')).status).toBe(401)
  })
})

describe('POST /social/seen', () => {
  it('marks everything as seen', async () => {
    const bob = await createUser()
    await add(await createUser(), bob)
    await add(await createUser(), bob)
    const res = await seen(bob)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ unseen: 0 })
    expect(await unseen(bob)).toEqual({ unseen: 0 })
  })

  it('leaves the events of other users alone', async () => {
    const alice = await createUser()
    const bob = await createUser()
    const carol = await createUser()
    await add(alice, bob)
    await add(alice, carol)
    await seen(bob)

    expect(await unseen(bob)).toEqual({ unseen: 0 })
    expect(await unseen(carol)).toEqual({ unseen: 1 })
  })

  it('counts events that happen afterwards again', async () => {
    const alice = await createUser()
    const bob = await createUser()
    const carol = await createUser()
    await add(alice, bob)
    await seen(bob)
    await seen(bob)
    await add(carol, bob)

    expect(await unseen(bob)).toEqual({ unseen: 1 })
  })

  it('requires a user', async () => {
    expect((await api('/social/seen', { method: 'POST' })).status).toBe(401)
  })
})
