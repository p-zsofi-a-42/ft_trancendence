import { describe, expect, it } from 'vitest'
import { api, createFriends, createUser, listenToRedis, pool, useCleanDatabase } from './helpers'

useCleanDatabase()

const uuid = () => crypto.randomUUID()

async function openChat(a: { id: number }, b: { id: number }) {
  const res = await api('/chats', { as: a.id, body: { id: String(b.id) } })
  expect(res.status).toBe(200)
  return res.body.id as string
}

const send = (as: number, chatId: string, body: unknown, clientId?: string) =>
  api(`/chats/${chatId}/messages`, { as, body: { body, ...(clientId ? { client_id: clientId } : {}) } })

const history = (as: number, chatId: string, query = '') => api(`/chats/${chatId}/messages${query}`, { as })
const markRead = (as: number, chatId: string, lastMessageId: unknown) =>
  api(`/chats/${chatId}/read`, { as, body: { last_message_id: lastMessageId } })

describe('POST /chats', () => {
  it('creates the conversation between two friends', async () => {
    const { a, b } = await createFriends()
    const res = await api('/chats', { as: a.id, body: { id: String(b.id) } })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      id: expect.stringMatching(/^\d+$/),
      user_a_id: String(Math.min(a.id, b.id)),
      user_b_id: String(Math.max(a.id, b.id)),
      created_at: expect.any(String),
    })
  })

  it('returns the same conversation for both users and for repeated calls', async () => {
    const { a, b } = await createFriends()
    const first = await openChat(a, b)

    expect(await openChat(b, a)).toBe(first)
    expect(await openChat(a, b)).toBe(first)
    expect((await pool.query('SELECT 1 FROM conversations')).rows).toHaveLength(1)
  })

  it('needs an accepted friendship', async () => {
    const alice = await createUser()
    const bob = await createUser()
    const stranger = await api('/chats', { as: alice.id, body: { id: String(bob.id) } })
    await api('/friends/add', { as: alice.id, body: { id: String(bob.id) } })
    const pending = await api('/chats', { as: alice.id, body: { id: String(bob.id) } })

    expect(stranger.status).toBe(403)
    expect(pending.status).toBe(403)
    expect((await pool.query('SELECT 1 FROM conversations')).rows).toHaveLength(0)
  })

  it('refuses users who blocked each other', async () => {
    const { a, b } = await createFriends()
    await pool.query('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)', [b.id, a.id])

    expect((await api('/chats', { as: a.id, body: { id: String(b.id) } })).status).toBe(403)
    expect((await api('/chats', { as: b.id, body: { id: String(a.id) } })).status).toBe(403)
  })

  it('refuses a conversation with yourself', async () => {
    const alice = await createUser()

    expect((await api('/chats', { as: alice.id, body: { id: String(alice.id) } })).status).toBe(400)
  })

  it.each([[undefined], [2], ['abc'], ['']])('rejects the id %j', async (value) => {
    const alice = await createUser()

    expect((await api('/chats', { as: alice.id, body: { id: value } })).status).toBe(400)
  })

  it('needs a token', async () => {
    expect((await api('/chats', { body: { id: '1' } })).status).toBe(401)
  })
})

describe('POST /chats/:id/messages', () => {
  it('stores a message and returns it', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const res = await send(a.id, chat, 'hello')

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      id: expect.stringMatching(/^\d+$/),
      sender_id: String(a.id),
      body: 'hello',
      client_id: null,
      created_at: expect.any(String),
    })
  })

  it('trims the text', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)

    expect((await send(a.id, chat, '  hello \n')).body.body).toBe('hello')
  })

  it.each([[''], ['   '], [undefined], [null], [42], [{}], [['a']]])('rejects the text %j', async (text) => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)

    expect((await send(a.id, chat, text)).status).toBe(400)
    expect((await pool.query('SELECT 1 FROM messages')).rows).toHaveLength(0)
  })

  it('accepts 2000 characters and rejects 2001', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)

    expect((await send(a.id, chat, 'x'.repeat(2000))).status).toBe(200)
    expect((await send(a.id, chat, 'x'.repeat(2001))).status).toBe(400)
  })

  it('counts characters, not bytes', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)

    expect((await send(a.id, chat, '😀'.repeat(2000))).status).toBe(200)
    expect((await send(a.id, chat, '😀'.repeat(2001))).status).toBe(400)
  })

  it('keeps text exactly as written, so scripts stay inert data', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const text = `<img src=x onerror=alert(1)> ' OR 1=1 --`

    expect((await send(a.id, chat, text)).body.body).toBe(text)
  })

  it('is delivered to the other user and notifies them through Redis', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const listener = await listenToRedis('chat*:*')
    try {
      const message = (await send(a.id, chat, 'ping')).body
      await listener.expectChannels([`chat:conv:${chat}`, `chats:changed:${b.id}`])
      expect((await history(b.id, chat)).body).toEqual([message])
    } finally {
      await listener.close()
    }
  })

  describe('with a client id', () => {
    it('returns the stored message instead of creating a duplicate when it is sent again', async () => {
      const { a, b } = await createFriends()
      const chat = await openChat(a, b)
      const clientId = uuid()
      const first = await send(a.id, chat, 'hello', clientId)
      const retry = await send(a.id, chat, 'hello', clientId)

      expect(first.body.client_id).toBe(clientId)
      expect(retry.status).toBe(200)
      expect(retry.body).toEqual(first.body)
      expect((await pool.query('SELECT 1 FROM messages')).rows).toHaveLength(1)
    })

    it('does not notify again for a retry', async () => {
      const { a, b } = await createFriends()
      const chat = await openChat(a, b)
      const clientId = uuid()
      await send(a.id, chat, 'hello', clientId)
      const listener = await listenToRedis('chat*:*')
      try {
        await send(a.id, chat, 'hello', clientId)
        await new Promise(resolve => setTimeout(resolve, 200))
        expect(listener.received).toEqual([])
      } finally {
        await listener.close()
      }
    })

    it('cannot be reused by the same sender in another conversation', async () => {
      const { a, b } = await createFriends()
      const c = await createUser()
      await api('/friends/add', { as: a.id, body: { id: String(c.id) } })
      await api('/friends/accept', { as: c.id, body: { id: String(a.id) } })
      const clientId = uuid()
      await send(a.id, await openChat(a, b), 'one', clientId)

      expect((await send(a.id, await openChat(a, c), 'two', clientId)).status).toBe(409)
    })

    it('may be chosen freely by different users', async () => {
      const { a, b } = await createFriends()
      const chat = await openChat(a, b)
      const clientId = uuid()

      expect((await send(a.id, chat, 'from a', clientId)).status).toBe(200)
      const fromB = await send(b.id, chat, 'from b', clientId)
      expect(fromB.status).toBe(200)
      expect(fromB.body.body).toBe('from b')
    })

    it.each([['not-a-uuid'], [123], ['12345678-1234-1234-1234-12345678901'], ['zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz']])(
      'rejects the client id %j',
      async (clientId) => {
        const { a, b } = await createFriends()
        const chat = await openChat(a, b)
        const res = await api(`/chats/${chat}/messages`, { as: a.id, body: { body: 'hi', client_id: clientId } })

        expect(res.status).toBe(400)
      },
    )
  })

  describe('access', () => {
    it('is refused for users who are not in the conversation', async () => {
      const { a, b } = await createFriends()
      const chat = await openChat(a, b)
      const outsider = await createUser()

      expect((await send(outsider.id, chat, 'let me in')).status).toBe(404)
      expect((await pool.query('SELECT 1 FROM messages')).rows).toHaveLength(0)
    })

    it('is refused for a conversation that does not exist', async () => {
      const alice = await createUser()

      expect((await send(alice.id, '999', 'hi')).status).toBe(404)
    })

    it.each([['abc'], ['1.5'], ['-1'], ['1234567890123456789']])('rejects the conversation id %s', async (chat) => {
      const alice = await createUser()

      expect((await send(alice.id, chat, 'hi')).status).toBe(400)
    })

    it('stops when the friendship ended', async () => {
      const { a, b } = await createFriends()
      const chat = await openChat(a, b)
      await api('/friends/remove', { as: a.id, body: { id: String(b.id) } })

      expect((await send(a.id, chat, 'still there?')).status).toBe(403)
      expect((await send(b.id, chat, 'still there?')).status).toBe(403)
    })

    it('stops when one user blocked the other', async () => {
      const { a, b } = await createFriends()
      const chat = await openChat(a, b)
      await pool.query('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)', [b.id, a.id])

      expect((await send(a.id, chat, 'hello?')).status).toBe(403)
      expect((await send(b.id, chat, 'hello?')).status).toBe(403)
    })

    it('needs a token', async () => {
      expect((await api('/chats/1/messages', { body: { body: 'hi' } })).status).toBe(401)
    })
  })
})

describe('GET /chats/:id/messages', () => {
  async function chatWithMessages(count: number) {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    for (let i = 1; i <= count; i++) await send(i % 2 ? a.id : b.id, chat, `message ${i}`)
    return { a, b, chat }
  }

  it('returns the messages newest first', async () => {
    const { a, chat } = await chatWithMessages(3)
    const res = await history(a.id, chat)

    expect(res.body.map((m: any) => m.body)).toEqual(['message 3', 'message 2', 'message 1'])
  })

  it('is empty for a new conversation', async () => {
    const { a, chat } = await chatWithMessages(0)

    expect((await history(a.id, chat)).body).toEqual([])
  })

  it('returns 50 messages by default', async () => {
    const { a, chat } = await chatWithMessages(0)
    await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, body) SELECT $1, $2, 'm' || g FROM generate_series(1, 60) g`,
      [chat, a.id],
    )

    expect((await history(a.id, chat)).body).toHaveLength(50)
  })

  it('pages backwards with limit and before', async () => {
    const { a, chat } = await chatWithMessages(5)
    const first = (await history(a.id, chat, '?limit=2')).body
    const second = (await history(a.id, chat, `?limit=2&before=${first[1].id}`)).body
    const third = (await history(a.id, chat, `?limit=2&before=${second[1].id}`)).body

    expect(first.map((m: any) => m.body)).toEqual(['message 5', 'message 4'])
    expect(second.map((m: any) => m.body)).toEqual(['message 3', 'message 2'])
    expect(third.map((m: any) => m.body)).toEqual(['message 1'])
  })

  it('allows a limit of 100', async () => {
    const { a, chat } = await chatWithMessages(0)
    await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, body) SELECT $1, $2, 'm' || g FROM generate_series(1, 120) g`,
      [chat, a.id],
    )

    expect((await history(a.id, chat, '?limit=100')).body).toHaveLength(100)
  })

  it.each([['?limit=0'], ['?limit=101'], ['?limit=abc'], ['?limit=-1'], ['?limit=1.5'], ['?before=abc'], ['?before=-1']])(
    'rejects %s',
    async (query) => {
      const { a, chat } = await chatWithMessages(1)

      expect((await history(a.id, chat, query)).status).toBe(400)
    },
  )

  it('uses the defaults for empty parameters', async () => {
    const { a, chat } = await chatWithMessages(2)

    expect((await history(a.id, chat, '?limit=&before=')).body).toHaveLength(2)
  })

  it('shows both users the same history', async () => {
    const { a, b, chat } = await chatWithMessages(3)

    expect((await history(b.id, chat)).body).toEqual((await history(a.id, chat)).body)
  })

  it('does not show messages to users who are not in the conversation', async () => {
    const { chat } = await chatWithMessages(2)
    const outsider = await createUser()
    const res = await history(outsider.id, chat)

    expect(res.status).toBe(404)
    expect(JSON.stringify(res.body)).not.toContain('message 1')
    expect(JSON.stringify(res.body)).not.toContain('message 2')
  })

  it('does not mix up messages of different conversations', async () => {
    const { a, b, chat } = await chatWithMessages(2)
    const c = await createUser()
    await api('/friends/add', { as: a.id, body: { id: String(c.id) } })
    await api('/friends/accept', { as: c.id, body: { id: String(a.id) } })
    const other = await openChat(a, c)
    await send(a.id, other, 'secret for c')

    expect(JSON.stringify((await history(b.id, chat)).body)).not.toContain('secret for c')
    expect((await history(b.id, other)).status).toBe(404)
  })

  it('stays readable after the friendship ended', async () => {
    const { a, b, chat } = await chatWithMessages(2)
    await api('/friends/remove', { as: a.id, body: { id: String(b.id) } })

    expect((await history(a.id, chat)).body).toHaveLength(2)
  })

  it('rejects an invalid conversation id', async () => {
    const alice = await createUser()

    expect((await history(alice.id, 'abc')).status).toBe(400)
  })

  it('needs a token', async () => {
    expect((await api('/chats/1/messages')).status).toBe(401)
  })
})

describe('GET /chats', () => {
  it('is empty without conversations', async () => {
    const alice = await createUser()

    expect((await api('/chats', { as: alice.id })).body).toEqual([])
  })

  it('shows the friend, the last message and the unread count of every conversation', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    await send(b.id, chat, 'first')
    await send(b.id, chat, 'second')
    const [entry] = (await api('/chats', { as: a.id })).body

    expect(entry).toEqual({
      id: chat,
      friend_id: String(b.id),
      friend_name: b.name,
      last_message_body: 'second',
      last_message_at: expect.any(String),
      unread_count: '2',
    })
  })

  it('counts only messages of the other user as unread', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    await send(a.id, chat, 'mine')

    expect((await api('/chats', { as: a.id })).body[0].unread_count).toBe('0')
    expect((await api('/chats', { as: b.id })).body[0].unread_count).toBe('1')
  })

  it('has no last message for an empty conversation', async () => {
    const { a, b } = await createFriends()
    await openChat(a, b)
    const [entry] = (await api('/chats', { as: a.id })).body

    expect(entry).toMatchObject({ last_message_body: null, last_message_at: null, unread_count: '0' })
  })

  it('puts the conversation with the newest message first', async () => {
    const me = await createUser()
    const first = await createUser()
    const second = await createUser()
    for (const friend of [first, second]) {
      await api('/friends/add', { as: me.id, body: { id: String(friend.id) } })
      await api('/friends/accept', { as: friend.id, body: { id: String(me.id) } })
    }
    const chatWithFirst = await openChat(me, first)
    const chatWithSecond = await openChat(me, second)
    await send(me.id, chatWithFirst, 'older')
    await send(me.id, chatWithSecond, 'newer')
    const order = (await api('/chats', { as: me.id })).body.map((c: any) => c.id)

    expect(order).toEqual([chatWithSecond, chatWithFirst])
    await send(me.id, chatWithFirst, 'newest')
    expect((await api('/chats', { as: me.id })).body.map((c: any) => c.id)).toEqual([chatWithFirst, chatWithSecond])
  })

  it('does not list conversations of other users', async () => {
    const { a, b } = await createFriends()
    await openChat(a, b)
    const outsider = await createUser()

    expect((await api('/chats', { as: outsider.id })).body).toEqual([])
  })

  it('is the same as /chats/all', async () => {
    const { a, b } = await createFriends()
    await send(b.id, await openChat(a, b), 'hi')

    expect((await api('/chats/all', { as: a.id })).body).toEqual((await api('/chats', { as: a.id })).body)
  })

  it('needs a token', async () => {
    expect((await api('/chats')).status).toBe(401)
    expect((await api('/chats/all')).status).toBe(401)
  })
})

describe('POST /chats/:id/read', () => {
  it('stores the read position and clears the unread count', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    await send(b.id, chat, 'one')
    const last = (await send(b.id, chat, 'two')).body.id
    const res = await markRead(a.id, chat, last)

    expect(res.body).toEqual({ conversation_id: chat, user_id: String(a.id), last_read_message_id: last })
    expect((await api('/chats', { as: a.id })).body[0].unread_count).toBe('0')
  })

  it('only clears what was read', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const first = (await send(b.id, chat, 'one')).body.id
    await send(b.id, chat, 'two')
    await markRead(a.id, chat, first)

    expect((await api('/chats', { as: a.id })).body[0].unread_count).toBe('1')
  })

  it('never moves backwards', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const first = (await send(b.id, chat, 'one')).body.id
    const second = (await send(b.id, chat, 'two')).body.id
    await markRead(a.id, chat, second)
    const res = await markRead(a.id, chat, first)

    expect(res.body.last_read_message_id).toBe(second)
    expect((await api('/chats', { as: a.id })).body[0].unread_count).toBe('0')
  })

  it('is tracked per user', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const last = (await send(b.id, chat, 'one')).body.id
    await markRead(a.id, chat, last)

    expect((await api('/chats', { as: b.id })).body[0].unread_count).toBe('0')
    const reply = (await send(a.id, chat, 'reply')).body.id
    expect((await api('/chats', { as: b.id })).body[0].unread_count).toBe('1')
    await markRead(b.id, chat, reply)
    expect((await api('/chats', { as: b.id })).body[0].unread_count).toBe('0')
  })

  it('refuses a message from another conversation', async () => {
    const { a, b } = await createFriends()
    const c = await createUser()
    await api('/friends/add', { as: a.id, body: { id: String(c.id) } })
    await api('/friends/accept', { as: c.id, body: { id: String(a.id) } })
    const chat = await openChat(a, b)
    const otherMessage = (await send(a.id, await openChat(a, c), 'elsewhere')).body.id
    const res = await markRead(a.id, chat, otherMessage)

    expect(res.status).toBe(400)
  })

  it('refuses a message that does not exist', async () => {
    const { a, b } = await createFriends()

    expect((await markRead(a.id, await openChat(a, b), '9999')).status).toBe(400)
  })

  it('is refused for users who are not in the conversation', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const last = (await send(a.id, chat, 'hi')).body.id
    const outsider = await createUser()

    expect((await markRead(outsider.id, chat, last)).status).toBe(404)
    expect((await pool.query('SELECT 1 FROM conversation_reads')).rows).toHaveLength(0)
  })

  it.each([[undefined], [5], [''], ['abc'], ['-1']])('rejects the message id %j', async (value) => {
    const { a, b } = await createFriends()

    expect((await markRead(a.id, await openChat(a, b), value)).status).toBe(400)
  })

  it('notifies the reader through Redis', async () => {
    const { a, b } = await createFriends()
    const chat = await openChat(a, b)
    const last = (await send(b.id, chat, 'hi')).body.id
    const listener = await listenToRedis('chats:changed:*')
    try {
      await markRead(a.id, chat, last)
      await listener.expectChannels([`chats:changed:${a.id}`])
    } finally {
      await listener.close()
    }
  })

  it('needs a token', async () => {
    expect((await api('/chats/1/read', { body: { last_message_id: '1' } })).status).toBe(401)
  })
})
