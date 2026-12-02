import { describe, expect, it } from 'vitest'
import { api, createFriends, createUser, listenToRedis, pool, useCleanDatabase } from './helpers'

useCleanDatabase()

const id = (user: { id: number }) => String(user.id)
const add = (from: { id: number }, to: { id: number } | string | number) =>
  api('/friends/add', { as: from.id, body: { id: typeof to === 'object' ? id(to) : String(to) } })
const accept = (who: { id: number }, from: { id: number }) => api('/friends/accept', { as: who.id, body: { id: id(from) } })
const decline = (who: { id: number }, from: { id: number }) => api('/friends/decline', { as: who.id, body: { id: id(from) } })
const remove = (who: { id: number }, friend: { id: number }) => api('/friends/remove', { as: who.id, body: { id: id(friend) } })
const block = (who: { id: number }, target: { id: number }) => api('/blocks/block', { as: who.id, body: { id: id(target) } })
const unblock = (who: { id: number }, target: { id: number }) => api('/blocks/unblock', { as: who.id, body: { id: id(target) } })
const friendRows = async () => (await pool.query('SELECT requester_id::int, addressee_id::int, status FROM friendships')).rows

describe('POST /friends/add', () => {
  it('sends a request that the other user sees as incoming', async () => {
    const alice = await createUser({ name: 'alice' })
    const bob = await createUser({ name: 'bob' })
    const res = await add(alice, bob)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ id: id(bob), friendship: 'outgoing' })
    expect((await api('/friends', { as: alice.id })).body).toEqual([{ id: id(bob), name: 'bob', friendship: 'outgoing' }])
    expect((await api('/friends', { as: bob.id })).body).toEqual([{ id: id(alice), name: 'alice', friendship: 'incoming' }])
  })

  it('is safe to repeat and creates one row only', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    const again = await add(alice, bob)

    expect(again.body.friendship).toBe('outgoing')
    expect(await friendRows()).toHaveLength(1)
  })

  it('shows an existing request of the other user as incoming instead of making a second one', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    const res = await add(bob, alice)

    expect(res.body.friendship).toBe('incoming')
    expect(await friendRows()).toHaveLength(1)
  })

  it('reports existing friends as friends', async () => {
    const { a, b } = await createFriends()

    expect((await add(a, b)).body.friendship).toBe('friends')
    expect((await add(b, a)).body.friendship).toBe('friends')
    expect(await friendRows()).toHaveLength(1)
  })

  it('refuses adding yourself', async () => {
    const alice = await createUser()

    expect((await add(alice, alice)).status).toBe(400)
  })

  it.each([[undefined], [5], [null], ['abc'], ['1.5'], ['-1'], [''], ['1 OR 1=1']])('rejects the id %j', async (value) => {
    const alice = await createUser()
    const res = await api('/friends/add', { as: alice.id, body: { id: value } })

    expect(res.status).toBe(400)
  })

  it('refuses a request in either direction when one user blocked the other', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await block(bob, alice)

    expect((await add(alice, bob)).status).toBe(403)
    expect((await add(bob, alice)).status).toBe(403)
    expect(await friendRows()).toHaveLength(0)
  })

  // The foreign key error for an unknown user id is mapped to 404, like blocks/block does.
  it('answers 404 for a user that does not exist', async () => {
    const alice = await createUser()
    const res = await add(alice, 9999)

    expect(res.status).toBe(404)
    expect(await friendRows()).toHaveLength(0)
  })

  it.each(['1234567890123456', '99999999999999999999', '-1', '1e3', ' 5'])('rejects the id %s', async (id) => {
    const alice = await createUser()

    expect((await api('/friends/add', { as: alice.id, body: { id } })).status).toBe(400)
  })

  it('needs a token', async () => {
    expect((await api('/friends/add', { body: { id: '2' } })).status).toBe(401)
  })
})

describe('POST /friends/accept', () => {
  it('makes both users friends', async () => {
    const alice = await createUser({ name: 'alice' })
    const bob = await createUser({ name: 'bob' })
    await add(alice, bob)
    const res = await accept(bob, alice)

    expect(res.body).toEqual({ id: id(alice), friendship: 'friends' })
    expect((await api('/friends', { as: alice.id })).body[0].friendship).toBe('friends')
    expect((await api('/friends', { as: bob.id })).body[0].friendship).toBe('friends')
  })

  it('cannot be done by the user who sent the request', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)

    expect((await accept(alice, bob)).status).toBe(404)
    expect((await friendRows())[0]!.status).toBe('pending')
  })

  it('needs a pending request', async () => {
    const alice = await createUser()
    const bob = await createUser()

    expect((await accept(bob, alice)).status).toBe(404)
  })

  it('cannot be done twice', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    await accept(bob, alice)

    expect((await accept(bob, alice)).status).toBe(404)
  })

  it('does not accept requests from users who are blocked', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    await pool.query('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)', [bob.id, alice.id])

    expect((await accept(bob, alice)).status).toBe(404)
  })

  it.each([[undefined], [3], ['x']])('rejects the id %j', async (value) => {
    const bob = await createUser()

    expect((await api('/friends/accept', { as: bob.id, body: { id: value } })).status).toBe(400)
  })

  it('needs a token', async () => {
    expect((await api('/friends/accept', { body: { id: '1' } })).status).toBe(401)
  })
})

describe('POST /friends/decline', () => {
  it('removes the request', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    const res = await decline(bob, alice)

    expect(res.status).toBe(200)
    expect(await friendRows()).toHaveLength(0)
    expect((await api('/friends', { as: alice.id })).body).toEqual([])
  })

  it('lets the sender send a new request afterwards', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    await decline(bob, alice)

    expect((await add(alice, bob)).body.friendship).toBe('outgoing')
  })

  it('cannot be done by the user who sent the request', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)

    expect((await decline(alice, bob)).status).toBe(404)
    expect(await friendRows()).toHaveLength(1)
  })

  it('does not end an existing friendship', async () => {
    const { a, b } = await createFriends()

    expect((await decline(b, a)).status).toBe(404)
    expect((await decline(a, b)).status).toBe(404)
    expect(await friendRows()).toHaveLength(1)
  })

  it('needs a token', async () => {
    expect((await api('/friends/decline', { body: { id: '1' } })).status).toBe(401)
  })
})

describe('POST /friends/remove', () => {
  it('lets either friend end the friendship', async () => {
    const first = await createFriends()
    expect((await remove(first.a, first.b)).status).toBe(200)
    const second = await createFriends()
    expect((await remove(second.b, second.a)).status).toBe(200)

    expect(await friendRows()).toHaveLength(0)
  })

  it('needs an accepted friendship', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)

    expect((await remove(alice, bob)).status).toBe(404)
    expect((await remove(bob, alice)).status).toBe(404)
    expect(await friendRows()).toHaveLength(1)
  })

  it('cannot end the friendship of two other users', async () => {
    const { a } = await createFriends()
    const stranger = await createUser()

    expect((await remove(stranger, a)).status).toBe(404)
    expect(await friendRows()).toHaveLength(1)
  })

  it('needs a token', async () => {
    expect((await api('/friends/remove', { body: { id: '1' } })).status).toBe(401)
  })
})

describe('GET /friends', () => {
  it('is empty without friends', async () => {
    const alice = await createUser()

    expect((await api('/friends', { as: alice.id })).body).toEqual([])
  })

  it('lists friends and requests from the point of view of the user, ordered by name', async () => {
    const me = await createUser({ name: 'me' })
    const zed = await createUser({ name: 'zed' })
    const amy = await createUser({ name: 'amy' })
    const kim = await createUser({ name: 'kim' })
    await add(me, zed)
    await add(amy, me)
    await add(me, kim)
    await accept(kim, me)

    expect((await api('/friends', { as: me.id })).body).toEqual([
      { id: id(amy), name: 'amy', friendship: 'incoming' },
      { id: id(kim), name: 'kim', friendship: 'friends' },
      { id: id(zed), name: 'zed', friendship: 'outgoing' },
    ])
  })

  it('does not show requests between other users', async () => {
    const me = await createUser()
    await createFriends()

    expect((await api('/friends', { as: me.id })).body).toEqual([])
  })

  it('hides blocked users', async () => {
    const { a, b } = await createFriends()
    await block(a, b)

    expect((await api('/friends', { as: a.id })).body).toEqual([])
    expect((await api('/friends', { as: b.id })).body).toEqual([])
  })

  it('exposes only the id, name and friendship', async () => {
    const { a } = await createFriends()
    const [friend] = (await api('/friends', { as: a.id })).body

    expect(Object.keys(friend).sort()).toEqual(['friendship', 'id', 'name'])
  })

  it('needs a token', async () => {
    expect((await api('/friends')).status).toBe(401)
  })
})

describe('blocking', () => {
  it('ends an accepted friendship and lists the user as blocked', async () => {
    const { a, b } = await createFriends()
    const res = await block(a, b)

    expect(res.body).toEqual({ id: id(b), friendship: 'blocked' })
    expect(await friendRows()).toHaveLength(0)
    expect((await api('/blocks', { as: a.id })).body).toEqual([{ id: id(b), name: b.name }])
  })

  it('removes a pending request in either direction', async () => {
    const alice = await createUser()
    const bob = await createUser()
    const carol = await createUser()
    await add(alice, bob)
    await add(carol, alice)
    await block(alice, bob)
    await block(alice, carol)

    expect(await friendRows()).toHaveLength(0)
  })

  it('can be repeated without a duplicate entry', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await block(alice, bob)

    expect((await block(alice, bob)).status).toBe(200)
    expect((await pool.query('SELECT 1 FROM blocks')).rows).toHaveLength(1)
  })

  it('is invisible to the blocked user', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await block(alice, bob)

    expect((await api('/blocks', { as: bob.id })).body).toEqual([])
  })

  it('refuses blocking yourself', async () => {
    const alice = await createUser()

    expect((await block(alice, alice)).status).toBe(400)
  })

  it('answers 404 for a user that does not exist', async () => {
    const alice = await createUser()

    expect((await api('/blocks/block', { as: alice.id, body: { id: '9999' } })).status).toBe(404)
  })

  it.each([[undefined], [3], ['abc'], ['']])('rejects the id %j', async (value) => {
    const alice = await createUser()

    expect((await api('/blocks/block', { as: alice.id, body: { id: value } })).status).toBe(400)
  })

  it('lists blocked users by name', async () => {
    const me = await createUser()
    const zed = await createUser({ name: 'zed' })
    const amy = await createUser({ name: 'amy' })
    await block(me, zed)
    await block(me, amy)

    expect((await api('/blocks', { as: me.id })).body.map((u: any) => u.name)).toEqual(['amy', 'zed'])
  })

  it('stops the blocked user from finding the blocker', async () => {
    const alice = await createUser({ name: 'alice' })
    const bob = await createUser({ name: 'bob' })
    await block(alice, bob)

    expect((await api('/users/search', { as: bob.id, body: { query: 'alice' } })).body).toEqual([])
  })

  it('does not bring the friendship back when the user is unblocked', async () => {
    const { a, b } = await createFriends()
    await block(a, b)
    await unblock(a, b)

    expect(await friendRows()).toHaveLength(0)
    expect((await api('/friends', { as: a.id })).body).toEqual([])
  })

  it('allows a new request after unblocking', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await block(alice, bob)
    await unblock(alice, bob)

    expect((await add(bob, alice)).body.friendship).toBe('outgoing')
  })

  it('needs a token', async () => {
    expect((await api('/blocks/block', { body: { id: '1' } })).status).toBe(401)
    expect((await api('/blocks')).status).toBe(401)
    expect((await api('/blocks/unblock', { body: { id: '1' } })).status).toBe(401)
  })
})

describe('unblocking', () => {
  it('removes the block', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await block(alice, bob)
    const res = await unblock(alice, bob)

    expect(res.body).toEqual({ id: id(bob), friendship: 'none' })
    expect((await api('/blocks', { as: alice.id })).body).toEqual([])
  })

  it('cannot remove a block made by the other user', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await block(alice, bob)
    await unblock(bob, alice)

    expect((await api('/blocks', { as: alice.id })).body).toHaveLength(1)
    expect((await add(bob, alice)).status).toBe(403)
  })

  it('is harmless for a user who was not blocked', async () => {
    const alice = await createUser()
    const bob = await createUser()

    expect((await unblock(alice, bob)).status).toBe(200)
  })

  it('refuses unblocking yourself', async () => {
    const alice = await createUser()

    expect((await unblock(alice, alice)).status).toBe(400)
  })
})

describe('live updates through Redis', () => {
  const channels = (...users: Array<{ id: number }>) => users.map(u => `friends:changed:${u.id}`)

  it('are sent to both users when a request is sent, accepted, declined or removed', async () => {
    const alice = await createUser()
    const bob = await createUser()
    const listener = await listenToRedis('friends:changed:*')
    try {
      await add(alice, bob)
      await listener.expectChannels(channels(alice, bob))
      listener.received.length = 0
      await accept(bob, alice)
      await listener.expectChannels(channels(alice, bob))
      listener.received.length = 0
      await remove(alice, bob)
      await listener.expectChannels(channels(alice, bob))
      listener.received.length = 0
      await add(alice, bob)
      listener.received.length = 0
      await decline(bob, alice)
      await listener.expectChannels(channels(alice, bob))
    } finally {
      await listener.close()
    }
  })

  it('are sent to both users when someone is blocked', async () => {
    const alice = await createUser()
    const bob = await createUser()
    const listener = await listenToRedis('friends:changed:*')
    try {
      await block(alice, bob)
      await listener.expectChannels(channels(alice, bob))
    } finally {
      await listener.close()
    }
  })

  it('are sent to the blocker only when a block is removed, and only if there was one', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await block(alice, bob)
    const listener = await listenToRedis('friends:changed:*')
    try {
      await unblock(bob, alice)
      await unblock(alice, bob)
      await listener.expectChannels(channels(alice))
    } finally {
      await listener.close()
    }
  })

  it('are not sent for a repeated request', async () => {
    const alice = await createUser()
    const bob = await createUser()
    await add(alice, bob)
    const listener = await listenToRedis('friends:changed:*')
    try {
      await add(alice, bob)
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(listener.received).toEqual([])
    } finally {
      await listener.close()
    }
  })
})
