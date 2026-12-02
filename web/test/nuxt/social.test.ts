import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import FriendList from '../../app/components/social/FriendList.vue'
import GetRequest from '../../app/components/social/GetRequest.vue'
import SendRequest from '../../app/components/social/SendRequest.vue'
import BlockedList from '../../app/components/social/BlockedList.vue'
import SocialPage from '../../app/pages/social.vue'
import { mockEndpoint } from '../helpers/endpoints'
import { clickButton, clickRowButton, queryButton, rowWithText, setInput } from '../helpers/forms'
import { mountInApp } from '../helpers/mount'

const { toastAdd, navigateToMock } = vi.hoisted(() => ({
  toastAdd: vi.fn(),
  navigateToMock: vi.fn(),
}))

mockNuxtImport('useToast', () => () => ({ add: toastAdd }))
mockNuxtImport('navigateTo', () => navigateToMock)

const bob = { id: '2', name: 'bob' }
const carol = { id: '3', name: 'carol' }
const dave = { id: '4', name: 'dave' }

const friendsGet = mockEndpoint('/api/friends', 'GET', [])
const addPost = mockEndpoint('/api/friends/add', 'POST')
const acceptPost = mockEndpoint('/api/friends/accept', 'POST')
const declinePost = mockEndpoint('/api/friends/decline', 'POST')
const removePost = mockEndpoint('/api/friends/remove', 'POST')
const blocksGet = mockEndpoint('/api/blocks', 'GET', [])
const blockPost = mockEndpoint('/api/blocks/block', 'POST')
const unblockPost = mockEndpoint('/api/blocks/unblock', 'POST')
const searchPost = mockEndpoint('/api/auth/search', 'POST', [])
const chatsPost = mockEndpoint('/api/chats', 'POST', { id: 11 })
const profileGet = mockEndpoint('/api/auth/profile', 'GET', { id: '1', name: 'alice' })
const seenPost = mockEndpoint('/api/social/seen', 'POST', { unseen: 0 })
const endpoints = [friendsGet, addPost, acceptPost, declinePost, removePost, blocksGet, blockPost, unblockPost, searchPost, chatsPost, profileGet, seenPost]

const toasted = (match: Record<string, string>) =>
  vi.waitFor(() => expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining(match)))

beforeEach(() => {
  clearNuxtData()
  endpoints.forEach(e => e.reset())
  toastAdd.mockClear()
  navigateToMock.mockClear()
})

describe('Friend list', () => {
  const friendRows = [
    { ...bob, friendship: 'friends' },
    { ...carol, friendship: 'incoming' },
    { ...dave, friendship: 'outgoing' },
  ]

  async function mountFriends(rows: unknown[] = friendRows) {
    friendsGet.respond(rows)
    const wrapper = await mountInApp(FriendList)
    await vi.waitFor(() => expect(friendsGet.calls.length).toBeGreaterThan(0))
    await flushPromises()
    if (rows.length) {
      await vi.waitFor(() => expect(wrapper.text()).toContain((rows[0] as { name: string }).name))
    }
    return wrapper
  }

  it('lists accepted friends only', async () => {
    const wrapper = await mountFriends()

    expect(wrapper.text()).toContain('bob')
    expect(wrapper.text()).not.toContain('carol')
    expect(wrapper.text()).not.toContain('dave')
    expect(wrapper.text()).not.toContain('No friends yet.')
  })

  it('shows a hint when there are no friends', async () => {
    const wrapper = await mountFriends([])

    expect(wrapper.text()).toContain('No friends yet.')
  })

  it('removes a friend and reloads the list', async () => {
    const wrapper = await mountFriends()
    friendsGet.respond([])
    await clickRowButton(wrapper.element, 'bob', 'Remove')

    expect(removePost.calls.map(c => c.body)).toEqual([{ id: '2' }])
    await vi.waitFor(() => expect(wrapper.text()).toContain('No friends yet.'))
  })

  it('explains that there is no friendship when removing fails with 404', async () => {
    removePost.fail(404, 'Not found')
    const wrapper = await mountFriends()
    await clickRowButton(wrapper.element, 'bob', 'Remove')

    await toasted({ title: 'Remove failed', description: 'No friendship with this user' })
  })

  it('blocks a friend and reloads the list', async () => {
    const wrapper = await mountFriends()
    friendsGet.respond([])
    await clickRowButton(wrapper.element, 'bob', 'Block')

    expect(blockPost.calls.map(c => c.body)).toEqual([{ id: '2' }])
    await vi.waitFor(() => expect(wrapper.text()).toContain('No friends yet.'))
  })

  it('reports a generic error when blocking fails unexpectedly', async () => {
    blockPost.fail(500, 'Boom')
    const wrapper = await mountFriends()
    await clickRowButton(wrapper.element, 'bob', 'Block')

    await toasted({ title: 'Block failed', description: 'An unexpected error occurred' })
  })

  it('opens the conversation with a friend', async () => {
    const wrapper = await mountFriends()
    await clickRowButton(wrapper.element, 'bob', 'Message')

    await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('/chats/11'))
    expect(chatsPost.calls.map(c => c.body)).toEqual([{ id: '2' }])
  })

  it('reports an error and stays on the page when the conversation cannot be opened', async () => {
    chatsPost.fail(404, 'Not found')
    const wrapper = await mountFriends()
    await clickRowButton(wrapper.element, 'bob', 'Message')

    await toasted({ title: 'Chat failed', description: 'No chat with this user' })
    expect(navigateToMock).not.toHaveBeenCalled()
  })
})

describe('Friend requests', () => {
  const requestRows = [
    { ...bob, friendship: 'incoming' },
    { ...carol, friendship: 'outgoing' },
    { ...dave, friendship: 'friends' },
  ]

  async function mountRequests(rows: unknown[] = requestRows) {
    friendsGet.respond(rows)
    const wrapper = await mountInApp(GetRequest)
    await vi.waitFor(() => expect(wrapper.text()).toMatch(/Incoming Requests/))
    await flushPromises()
    return wrapper
  }

  it('separates incoming from outgoing requests and ignores friends', async () => {
    const wrapper = await mountRequests()
    const text = wrapper.text()

    expect(text).toContain('bob')
    expect(text).toContain('carol')
    expect(text).not.toContain('dave')
    expect(text).not.toContain('No incoming requests.')
    expect(text).not.toContain('No sent requests.')
  })

  it('shows hints when there are no requests', async () => {
    const wrapper = await mountRequests([])

    expect(wrapper.text()).toContain('No incoming requests.')
    expect(wrapper.text()).toContain('No sent requests.')
  })

  it('only offers accept and decline for incoming requests', async () => {
    const wrapper = await mountRequests()

    expect(rowWithText(wrapper.element, 'bob').querySelectorAll('button')).toHaveLength(2)
    expect(rowWithText(wrapper.element, 'carol').querySelectorAll('button')).toHaveLength(0)
  })

  it('accepts an incoming request and reloads the list', async () => {
    const wrapper = await mountRequests()
    friendsGet.respond([{ ...bob, friendship: 'friends' }])
    await clickRowButton(wrapper.element, 'bob', 0)

    expect(acceptPost.calls.map(c => c.body)).toEqual([{ id: '2' }])
    await vi.waitFor(() => expect(wrapper.text()).toContain('No incoming requests.'))
  })

  it('declines an incoming request and reloads the list', async () => {
    const wrapper = await mountRequests()
    friendsGet.respond([])
    await clickRowButton(wrapper.element, 'bob', 1)

    expect(declinePost.calls.map(c => c.body)).toEqual([{ id: '2' }])
    await vi.waitFor(() => expect(wrapper.text()).toContain('No incoming requests.'))
  })

  it('explains that the request is gone when accepting fails with 404', async () => {
    acceptPost.fail(404, 'Not found')
    const wrapper = await mountRequests()
    await clickRowButton(wrapper.element, 'bob', 0)

    await toasted({ title: 'Request failed', description: 'No pending request from this user' })
  })

  it('reports a generic error when declining fails unexpectedly', async () => {
    declinePost.fail(500, 'Boom')
    const wrapper = await mountRequests()
    await clickRowButton(wrapper.element, 'bob', 1)

    await toasted({ title: 'Request failed', description: 'An unexpected error occurred' })
  })
})

describe('Sending friend requests', () => {
  async function search(wrapper: Awaited<ReturnType<typeof mountInApp>>, query: string) {
    await setInput(wrapper.element.querySelector('input[placeholder="Search for users..."]') as HTMLInputElement, query)
    await clickButton(wrapper.element, 'Search')
    await flushPromises()
  }

  it('sends the typed query to the search endpoint', async () => {
    const wrapper = await mountInApp(SendRequest)
    await search(wrapper, 'bo')

    await vi.waitFor(() => expect(searchPost.calls.map(c => c.body)).toEqual([{ query: 'bo' }]))
  })

  it('shows the friendship status of every result', async () => {
    searchPost.respond([
      { ...bob, friendship: 'none' },
      { ...carol, friendship: 'friends' },
      { ...dave, friendship: 'outgoing' },
      { id: '5', name: 'erin', friendship: 'incoming' },
    ])
    const wrapper = await mountInApp(SendRequest)
    await search(wrapper, 'a')

    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    expect(queryButton(rowWithText(wrapper.element, 'bob'), 'Add friend')).toBeTruthy()
    expect(queryButton(rowWithText(wrapper.element, 'carol'), 'Friends')).toBeTruthy()
    expect(queryButton(rowWithText(wrapper.element, 'dave'), 'Request sent')).toBeTruthy()
    expect(queryButton(rowWithText(wrapper.element, 'erin'), 'Request pending')).toBeTruthy()
  })

  it('sends a friend request and shows the status returned by the server', async () => {
    searchPost.respond([{ ...bob, friendship: 'none' }])
    addPost.respond({ id: '2', friendship: 'friends' })
    const wrapper = await mountInApp(SendRequest)
    await search(wrapper, 'bob')
    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    await clickRowButton(wrapper.element, 'bob', 'Add friend')

    expect(addPost.calls.map(c => c.body)).toEqual([{ id: '2' }])
    await vi.waitFor(() => expect(queryButton(rowWithText(wrapper.element, 'bob'), 'Friends')).toBeTruthy())
  })

  it('tells the user when the request already exists', async () => {
    searchPost.respond([{ ...bob, friendship: 'none' }])
    addPost.fail(409, 'Conflict')
    const wrapper = await mountInApp(SendRequest)
    await search(wrapper, 'bob')
    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    await clickRowButton(wrapper.element, 'bob', 'Add friend')

    await toasted({ title: 'Request failed', description: 'Request already exists' })
  })

  it('reports a failed search', async () => {
    searchPost.fail(500, 'Boom')
    const wrapper = await mountInApp(SendRequest)
    await search(wrapper, 'bob')

    await toasted({ title: 'Search failed', description: 'An unexpected error occurred' })
  })
})

describe('Blocked list', () => {
  it('lists the blocked users', async () => {
    blocksGet.respond([bob, carol])
    const wrapper = await mountInApp(BlockedList)

    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    expect(wrapper.text()).toContain('carol')
    expect(wrapper.text()).not.toContain('No blocked users yet.')
  })

  it('shows a hint when nobody is blocked', async () => {
    const wrapper = await mountInApp(BlockedList)

    await vi.waitFor(() => expect(wrapper.text()).toContain('No blocked users yet.'))
  })

  it('unblocks a user and reloads the list', async () => {
    blocksGet.respond([bob])
    const wrapper = await mountInApp(BlockedList)
    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    blocksGet.respond([])
    await clickRowButton(wrapper.element, 'bob', 'Unblock')

    expect(unblockPost.calls.map(c => c.body)).toEqual([{ id: '2' }])
    await vi.waitFor(() => expect(wrapper.text()).toContain('No blocked users yet.'))
  })

  it('reports a failed unblock and keeps the user listed', async () => {
    unblockPost.fail(500, 'Boom')
    blocksGet.respond([bob])
    const wrapper = await mountInApp(BlockedList)
    await vi.waitFor(() => expect(wrapper.text()).toContain('bob'))
    await clickRowButton(wrapper.element, 'bob', 'Unblock')

    await toasted({ title: 'Unblock failed' })
    expect(wrapper.text()).toContain('bob')
  })
})

describe('Social page', () => {
  it('redirects to the login page when not logged in', async () => {
    profileGet.fail(401, 'Unauthorized')
    await mountInApp(SocialPage)
    await flushPromises()

    expect(navigateToMock).toHaveBeenCalledWith('/login')
  })

  it('offers all four tabs', async () => {
    const wrapper = await mountInApp(SocialPage)
    await flushPromises()

    for (const label of ['Friends', 'Requests', 'Blocked', 'Add a Friend']) {
      expect(wrapper.text()).toContain(label)
    }
  })

  describe('social activity', () => {
    const activity = () => useNuxtData<{ unseen: number }>('social-activity').data

    it('marks the activity as seen when opened and clears the unseen count', async () => {
      activity().value = { unseen: 3 }
      await mountInApp(SocialPage)

      await vi.waitFor(() => expect(seenPost.calls).toHaveLength(1))
      await vi.waitFor(() => expect(activity().value).toEqual({ unseen: 0 }))
    })

    it('marks activity that arrives while the page is open as seen right away', async () => {
      await mountInApp(SocialPage)
      await vi.waitFor(() => expect(seenPost.calls).toHaveLength(1))
      await flushPromises()

      activity().value = { unseen: 1 }

      await vi.waitFor(() => expect(seenPost.calls).toHaveLength(2))
    })

    it('does not ask again while nothing is unseen', async () => {
      await mountInApp(SocialPage)
      await vi.waitFor(() => expect(seenPost.calls).toHaveLength(1))
      await flushPromises()

      activity().value = { unseen: 0 }
      await flushPromises()

      expect(seenPost.calls).toHaveLength(1)
    })
  })

  it('badges the requests tab with the number of incoming requests', async () => {
    friendsGet.respond([
      { ...bob, friendship: 'incoming' },
      { ...carol, friendship: 'incoming' },
      { ...dave, friendship: 'friends' },
    ])
    const wrapper = await mountInApp(SocialPage)

    await vi.waitFor(() => {
      const tab = Array.from(wrapper.element.querySelectorAll('[role="tab"]')).find(t => t.textContent?.includes('Requests'))
      expect(tab?.textContent).toContain('2')
    })
  })
})
