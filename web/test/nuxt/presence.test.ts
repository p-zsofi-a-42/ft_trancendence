import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { mockEndpoint } from '../helpers/endpoints'
import { lastSocket, MockWebSocket, stubWebSocket } from '../helpers/websocket'

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }))
mockNuxtImport('refreshNuxtData', () => refreshMock)

const ticketPost = mockEndpoint('/api/presence/ws-ticket', 'POST', { ticket: 'tkt' })

let presence: ReturnType<typeof usePresence>

beforeEach(() => {
  ticketPost.reset()
  refreshMock.mockClear()
  stubWebSocket()
  presence = usePresence()
  presence.onlineIds.value = []
})

afterEach(() => {
  presence.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function connect() {
  presence.start()
  await vi.waitFor(() => expect(MockWebSocket.instances.length).toBeGreaterThan(0))
  return lastSocket()!
}

describe('usePresence', () => {
  it('connects once with a ticket from the server', async () => {
    const socket = await connect()
    presence.start()

    expect(socket.url).toMatch(/^wss?:\/\/.+\/ws\/presence\?ticket=tkt$/)
    expect(ticketPost.calls).toHaveLength(1)
    expect(MockWebSocket.instances).toHaveLength(1)
  })

  describe('messages', () => {
    it('replaces the online users with a snapshot', async () => {
      const socket = await connect()
      presence.onlineIds.value = ['9']
      socket.receive({ type: 'snapshot', online: ['1', '2'] })

      expect(presence.onlineIds.value).toEqual(['1', '2'])
    })

    it('adds and removes users as they come and go without duplicates', async () => {
      const socket = await connect()
      socket.receive({ type: 'presence', userId: '1', online: true })
      socket.receive({ type: 'presence', userId: '2', online: true })
      socket.receive({ type: 'presence', userId: '1', online: true })
      expect([...presence.onlineIds.value].sort()).toEqual(['1', '2'])

      socket.receive({ type: 'presence', userId: '1', online: false })
      expect(presence.onlineIds.value).toEqual(['2'])
    })

    it('refreshes the friend and block lists and the social activity when friendships change', async () => {
      const socket = await connect()
      socket.receive({ type: 'friends' })

      expect(refreshMock).toHaveBeenCalledWith(['friends-list', 'blocked-list', 'social-activity'])
    })

    it('refreshes the unread counts when a chat changes', async () => {
      const socket = await connect()
      socket.receive({ type: 'chats' })

      expect(refreshMock).toHaveBeenCalledWith('chats-unread')
    })

    it('ignores messages from a connection that was replaced', async () => {
      const old = await connect()
      presence.stop()
      presence.start()
      await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(2))
      old.receive({ type: 'snapshot', online: ['7'] })

      expect(presence.onlineIds.value).toEqual([])
    })
  })

  describe('keeping the connection alive', () => {
    it('refreshes unread counts when connected, because pushes were missed while offline', async () => {
      const socket = await connect()
      socket.open()

      expect(refreshMock).toHaveBeenCalledWith('chats-unread')
    })

    it('pings every 30 seconds and asks for a snapshot every 60 seconds', async () => {
      const socket = await connect()
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
      socket.open()

      vi.advanceTimersByTime(30_000)
      expect(socket.sent.map(s => JSON.parse(s))).toEqual([{ type: 'ping' }])

      vi.advanceTimersByTime(30_000)
      expect(socket.sent.map(s => JSON.parse(s))).toEqual([{ type: 'ping' }, { type: 'snapshot' }, { type: 'ping' }])
    })

    it('stops pinging when the connection closes', async () => {
      const socket = await connect()
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
      socket.open()
      socket.drop()
      vi.advanceTimersByTime(25_000)

      expect(socket.sent).toHaveLength(0)
    })
  })

  describe('reconnecting', () => {
    // Drops the connection and lets the reconnect timer fire after `delay`; returns the next socket.
    async function dropAndReconnect(socket: MockWebSocket, delay: number) {
      const before = MockWebSocket.instances.length
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      socket.drop()
      vi.advanceTimersByTime(delay - 1)
      expect(MockWebSocket.instances).toHaveLength(before)
      vi.advanceTimersByTime(1)
      vi.useRealTimers()
      await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(before + 1))
      return lastSocket()!
    }

    it('clears the online users when the connection drops', async () => {
      const socket = await connect()
      socket.receive({ type: 'snapshot', online: ['1'] })
      socket.drop()

      expect(presence.onlineIds.value).toEqual([])
    })

    it('doubles the wait between attempts up to 30 seconds', async () => {
      let socket = await connect()
      for (const delay of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
        socket = await dropAndReconnect(socket, delay)
      }
    })

    it('starts again at one second after a successful connection', async () => {
      let socket = await connect()
      socket = await dropAndReconnect(socket, 1000)
      socket = await dropAndReconnect(socket, 2000)
      socket.open()
      await dropAndReconnect(socket, 1000)
    })

    it('retries when the ticket cannot be fetched', async () => {
      ticketPost.fail(500, 'Boom')
      presence.start()
      await vi.waitFor(() => expect(ticketPost.calls).toHaveLength(1))
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(MockWebSocket.instances).toHaveLength(0)

      // The first retry comes after one second
      ticketPost.respond({ ticket: 'second' })
      await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(1), { timeout: 3000 })
      expect(lastSocket()!.url).toContain('ticket=second')
    })
  })

  describe('stop', () => {
    it('closes the connection, clears the online users and does not reconnect', async () => {
      const socket = await connect()
      socket.receive({ type: 'snapshot', online: ['1'] })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      presence.stop()
      vi.advanceTimersByTime(60_000)

      expect(socket.close).toHaveBeenCalled()
      expect(presence.onlineIds.value).toEqual([])
      expect(MockWebSocket.instances).toHaveLength(1)
    })

    it('does not open a connection when stopped while the ticket was being fetched', async () => {
      presence.start()
      presence.stop()
      await vi.waitFor(() => expect(ticketPost.calls).toHaveLength(1))
      await new Promise(resolve => setTimeout(resolve, 20))

      expect(MockWebSocket.instances).toHaveLength(0)
    })
  })
})
