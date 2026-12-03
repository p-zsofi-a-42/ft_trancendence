import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import Conversation from '../../app/components/chat/Conversation.vue'
import Messages from '../../app/components/chat/Messages.vue'
import { mockEndpoint } from '../helpers/endpoints'
import { clickButton, queryButton, rowWithText, setInput } from '../helpers/forms'
import { mountInApp } from '../helpers/mount'
import { lastSocket, MockWebSocket, stubWebSocket } from '../helpers/websocket'

const { toastAdd, navigateToMock } = vi.hoisted(() => ({
  toastAdd: vi.fn(),
  navigateToMock: vi.fn(),
}))

mockNuxtImport('useToast', () => () => ({ add: toastAdd }))
mockNuxtImport('navigateTo', () => navigateToMock)

const friend = { id: '2', name: 'bob', friendship: 'friends' as const }
const msg = (id: string, sender: string, body: string) => ({
  id, sender_id: sender, body, client_id: null, created_at: '2026-01-01T10:00:00Z',
})

const messagesGet = mockEndpoint('/api/chats/5/messages', 'GET', [])
const messagesPost = mockEndpoint('/api/chats/5/messages', 'POST')
const readPost = mockEndpoint('/api/chats/5/read', 'POST')
const ticketPost = mockEndpoint('/api/chats/5/ws-ticket', 'POST', { ticket: 'tkt' })
const friendsGet = mockEndpoint('/api/friends', 'GET', [])
const chatsGet = mockEndpoint('/api/chats', 'GET', [])
const chatsPost = mockEndpoint('/api/chats', 'POST', { id: '5', user_a_id: '1', user_b_id: '2', created_at: '' })
const endpoints = [messagesGet, messagesPost, readPost, ticketPost, friendsGet, chatsGet, chatsPost]

beforeEach(() => {
  clearNuxtData()
  endpoints.forEach(e => e.reset())
  toastAdd.mockClear()
  navigateToMock.mockClear()
  stubWebSocket()
  useUserSession().session.value = { user: { id: '1', name: 'alice' } }
  // happy-dom does not implement Element.scrollTo
  Element.prototype.scrollTo = vi.fn()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function mountConversation(history?: ReturnType<typeof msg>[]) {
  // The API returns the newest message first
  if (history) messagesGet.respond(history)
  const wrapper = await mountInApp(Conversation, {
    props: { conversationId: '5', friendUser: friend },
  })
  await flushPromises()
  return wrapper
}

const input = (wrapper: Awaited<ReturnType<typeof mountConversation>>) =>
  wrapper.element.querySelector('input[placeholder="Write a message"]') as HTMLInputElement

async function type(wrapper: Awaited<ReturnType<typeof mountConversation>>, value: string) {
  await setInput(input(wrapper), value)
}

describe('Conversation', () => {
  it('shows the messages oldest first and aligns my own to the right', async () => {
    const wrapper = await mountConversation([msg('3', '2', 'third'), msg('2', '1', 'second'), msg('1', '2', 'first')])

    const bodies = Array.from(wrapper.element.querySelectorAll('li p')).map(p => p.textContent?.trim())
    expect(bodies).toEqual(['first', 'second', 'third'])
    expect(rowWithText(wrapper.element, 'second').innerHTML).toContain('ml-auto')
    expect(rowWithText(wrapper.element, 'first').innerHTML).not.toContain('ml-auto')
  })

  it('shows the name of the friend', async () => {
    const wrapper = await mountConversation()

    expect(wrapper.text()).toContain('bob')
  })

  it('emits close from the back button', async () => {
    const wrapper = await mountConversation()
    wrapper.element.querySelector<HTMLButtonElement>('button[aria-label="Back to messages"]')!.click()

    expect(wrapper.findComponent(Conversation).emitted('close')).toHaveLength(1)
  })

  it('opens the profile of the friend from the info button', async () => {
    const wrapper = await mountConversation()
    wrapper.element.querySelector<HTMLButtonElement>('button[aria-label="View profile"]')!.click()

    expect(navigateToMock).toHaveBeenCalledWith('/profile/2')
  })

  describe('loading', () => {
    it.each([
      [403, 'You cannot message this user.'],
      [404, 'This conversation does not exist.'],
    ])('explains a %i error', async (status, text) => {
      messagesGet.fail(status, 'x')
      const wrapper = await mountConversation()

      expect(wrapper.text()).toContain(text)
    })

    it('marks the newest message as read when opened', async () => {
      await mountConversation([msg('9', '2', 'newest'), msg('8', '2', 'older')])

      await vi.waitFor(() => expect(readPost.calls.map(c => c.body)).toEqual([{ last_message_id: '9' }]))
    })

    it('does not mark anything as read in an empty conversation', async () => {
      await mountConversation()

      expect(readPost.calls).toHaveLength(0)
    })
  })

  describe('sending', () => {
    it('disables sending for empty and whitespace-only input', async () => {
      const wrapper = await mountConversation()
      expect(queryButton(wrapper.element, 'Send')?.disabled).toBe(true)

      await type(wrapper, '   ')
      expect(queryButton(wrapper.element, 'Send')?.disabled).toBe(true)

      await type(wrapper, 'hi')
      expect(queryButton(wrapper.element, 'Send')?.disabled).toBe(false)
    })

    it('limits the message length to 2000 characters', async () => {
      const wrapper = await mountConversation()

      expect(input(wrapper).maxLength).toBe(2000)
    })

    it('sends the trimmed text with a client id, shows the reply and clears the input', async () => {
      messagesPost.respond(msg('10', '1', 'hello'))
      const wrapper = await mountConversation()
      await type(wrapper, '  hello  ')
      await clickButton(wrapper.element, 'Send')

      await vi.waitFor(() => expect(wrapper.text()).toContain('hello'))
      expect(messagesPost.calls).toHaveLength(1)
      expect(messagesPost.calls[0]!.body).toEqual({ body: 'hello', client_id: expect.stringMatching(/^[0-9a-f-]{36}$/) })
      expect(input(wrapper).value).toBe('')
      await vi.waitFor(() => expect(readPost.calls.map(c => c.body)).toContainEqual({ last_message_id: '10' }))
    })

    it('keeps the text and reuses the client id when retrying after a failure', async () => {
      messagesPost.fail(500, 'Boom')
      const wrapper = await mountConversation()
      await type(wrapper, 'hello')
      await clickButton(wrapper.element, 'Send')
      await vi.waitFor(() => expect(wrapper.text()).toContain('The message could not be sent.'))
      expect(input(wrapper).value).toBe('hello')

      messagesPost.respond(msg('10', '1', 'hello'))
      await vi.waitFor(() => expect(queryButton(wrapper.element, 'Send')?.disabled).toBe(false))
      await clickButton(wrapper.element, 'Send')
      await vi.waitFor(() => expect(messagesPost.calls).toHaveLength(2))

      expect(messagesPost.calls[1]!.body).toEqual(messagesPost.calls[0]!.body)
    })

    it('uses a new client id when the text changed after a failure', async () => {
      messagesPost.fail(500, 'Boom')
      const wrapper = await mountConversation()
      await type(wrapper, 'hello')
      await clickButton(wrapper.element, 'Send')
      await vi.waitFor(() => expect(wrapper.text()).toContain('The message could not be sent.'))

      await type(wrapper, 'hello again')
      await vi.waitFor(() => expect(queryButton(wrapper.element, 'Send')?.disabled).toBe(false))
      await clickButton(wrapper.element, 'Send')
      await vi.waitFor(() => expect(messagesPost.calls).toHaveLength(2))

      const [first, second] = messagesPost.calls.map(c => (c.body as { client_id: string }).client_id)
      expect(first).not.toBe(second)
    })

    it.each([
      [403, 'You cannot message this user.'],
      [404, 'This conversation does not exist.'],
      [400, 'The message must be between 1 and 2000 characters.'],
      [500, 'The message could not be sent.'],
    ])('explains a %i error', async (status, text) => {
      messagesPost.fail(status, 'x')
      const wrapper = await mountConversation()
      await type(wrapper, 'hello')
      await clickButton(wrapper.element, 'Send')

      await vi.waitFor(() => expect(wrapper.text()).toContain(text))
    })

    it('sends the user to the login page when the session expired', async () => {
      messagesPost.fail(401, 'Unauthorized')
      const wrapper = await mountConversation()
      await type(wrapper, 'hello')
      await clickButton(wrapper.element, 'Send')

      await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('/login'))
    })
  })

  describe('live updates', () => {
    async function connected(history: ReturnType<typeof msg>[] = []) {
      const wrapper = await mountConversation(history)
      await vi.waitFor(() => expect(lastSocket()).toBeTruthy())
      return wrapper
    }

    it('connects with a one-time ticket', async () => {
      await connected()

      expect(ticketPost.calls).toHaveLength(1)
      expect(lastSocket()!.url).toMatch(/^wss?:\/\/.+\/ws\/chat\?ticket=tkt$/)
    })

    it('shows messages pushed by the server and marks them as read', async () => {
      const wrapper = await connected()
      lastSocket()!.receive({ type: 'message', message: msg('20', '2', 'pushed') })

      await vi.waitFor(() => expect(wrapper.text()).toContain('pushed'))
      await vi.waitFor(() => expect(readPost.calls.map(c => c.body)).toContainEqual({ last_message_id: '20' }))
    })

    it('ignores pushed events that are not messages', async () => {
      const wrapper = await connected()
      lastSocket()!.receive({ type: 'typing' })
      await flushPromises()

      expect(wrapper.element.querySelectorAll('li')).toHaveLength(0)
    })

    it('shows a message only once when it arrives both by push and as the reply to sending', async () => {
      const mine = msg('30', '1', 'dup')
      messagesPost.respond(mine)
      const wrapper = await connected()
      lastSocket()!.receive({ type: 'message', message: mine })
      await type(wrapper, 'dup')
      await clickButton(wrapper.element, 'Send')
      await vi.waitFor(() => expect(messagesPost.calls).toHaveLength(1))
      await flushPromises()

      expect(wrapper.element.querySelectorAll('li')).toHaveLength(1)
    })

    it('reconnects after the connection drops', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      try {
        await connected()
        const first = lastSocket()!
        first.drop()
        await vi.advanceTimersByTimeAsync(2000)

        await vi.waitFor(() => expect(MockWebSocket.instances.length).toBe(2))
      } finally {
        vi.useRealTimers()
      }
    })

    it('closes the connection and does not reconnect when the conversation is left', async () => {
      const wrapper = await connected()
      const socket = lastSocket()!
      wrapper.unmount()

      expect(socket.close).toHaveBeenCalled()
      await new Promise(resolve => setTimeout(resolve, 2100))
      expect(MockWebSocket.instances).toHaveLength(1)
    })
  })
})

describe('Messages panel', () => {
  const friendRows = [
    { id: '2', name: 'bob', friendship: 'friends' },
    { id: '3', name: 'carol', friendship: 'friends' },
    { id: '4', name: 'dave', friendship: 'incoming' },
  ]
  const chatRow = (friendId: string, unread: string, lastAt: string | null) => ({
    id: `c${friendId}`, friend_id: friendId, friend_name: '', last_message_body: null, last_message_at: lastAt, unread_count: unread,
  })

  async function mountPanel() {
    const wrapper = await mountInApp(Messages)
    await flushPromises()
    await wrapper.element.querySelector<HTMLButtonElement>('button[aria-expanded]')?.click()
    await flushPromises()
    return wrapper
  }

  it('is collapsed with a total unread badge', async () => {
    friendsGet.respond(friendRows)
    chatsGet.respond([chatRow('2', '2', null), chatRow('3', '1', null)])
    const wrapper = await mountInApp(Messages)
    await flushPromises()

    const trigger = wrapper.element.querySelector('button[aria-expanded]')
    expect(trigger?.textContent).toContain('Messages')
    expect(trigger?.textContent).toContain('3')
  })

  it('lists friends only, most recently contacted first, with unread badges', async () => {
    friendsGet.respond(friendRows)
    chatsGet.respond([chatRow('2', '0', '2026-01-01T10:00:00Z'), chatRow('3', '4', '2026-02-01T10:00:00Z')])
    const wrapper = await mountPanel()

    await vi.waitFor(() => expect(wrapper.text()).toContain('carol'))
    const rows = Array.from(wrapper.element.querySelectorAll('li')).map(li => li.textContent ?? '')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain('carol')
    expect(rows[0]).toContain('4')
    expect(rows[1]).toContain('bob')
    expect(wrapper.text()).not.toContain('dave')
  })

  it('shows a hint when there are no friends', async () => {
    const wrapper = await mountPanel()

    await vi.waitFor(() => expect(wrapper.text()).toContain('No friends :('))
  })

  it('shows an error when the friends cannot be loaded', async () => {
    friendsGet.fail(500, 'Boom')
    const wrapper = await mountPanel()

    await vi.waitFor(() => expect(wrapper.text()).toContain('Could not load friends.'))
  })

  it('opens a conversation with a friend and goes back to the list', async () => {
    friendsGet.respond(friendRows)
    const wrapper = await mountPanel()
    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    wrapper.element.querySelector<HTMLButtonElement>('button[aria-label="Message bob"]')!.click()

    await vi.waitFor(() => expect(wrapper.element.querySelector('input[placeholder="Write a message"]')).toBeTruthy())
    expect(chatsPost.calls.map(c => c.body)).toEqual([{ id: '2' }])

    wrapper.element.querySelector<HTMLButtonElement>('button[aria-label="Back to messages"]')!.click()
    await vi.waitFor(() => expect(wrapper.element.querySelector('input[placeholder="Write a message"]')).toBeNull())
    expect(wrapper.text()).toContain('carol')
  })

  it('stays on the list and reports an error when the conversation cannot be opened', async () => {
    chatsPost.fail(500, 'Boom')
    friendsGet.respond(friendRows)
    const wrapper = await mountPanel()
    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    wrapper.element.querySelector<HTMLButtonElement>('button[aria-label="Message bob"]')!.click()

    await vi.waitFor(() =>
      expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: 'Chat failed' })),
    )
    expect(wrapper.element.querySelector('input[placeholder="Write a message"]')).toBeNull()
  })
})
