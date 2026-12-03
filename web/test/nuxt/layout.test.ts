import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import { flushPromises } from '@vue/test-utils'
import DefaultLayout from '../../app/layouts/default.vue'
import { mockEndpoint } from '../helpers/endpoints'
import { mountInApp } from '../helpers/mount'
import { stubWebSocket } from '../helpers/websocket'

const activityGet = mockEndpoint('/api/social/activity', 'GET', { unseen: 0 })
const ticketPost = mockEndpoint('/api/presence/ws-ticket', 'POST', { ticket: 'tkt' })
const friendsGet = mockEndpoint('/api/friends', 'GET', [])
const chatsGet = mockEndpoint('/api/chats', 'GET', [])
const endpoints = [activityGet, ticketPost, friendsGet, chatsGet]

const dot = (wrapper: Awaited<ReturnType<typeof mountInApp>>) =>
  wrapper.element.querySelector('[aria-label="New Social activity"]')

beforeEach(() => {
  clearNuxtData()
  endpoints.forEach(e => e.reset())
  stubWebSocket()
  useUserSession().session.value = { user: { id: '1', name: 'alice' } }
})

afterEach(() => {
  usePresence().stop()
  vi.unstubAllGlobals()
})

describe('Social activity indicator in the header', () => {
  it('is shown on the Social link when there is unseen activity', async () => {
    activityGet.respond({ unseen: 2 })
    const wrapper = await mountInApp(DefaultLayout)

    await vi.waitFor(() => expect(dot(wrapper)).not.toBeNull())
    expect(activityGet.calls).toHaveLength(1)
  })

  it('is hidden when everything has been seen', async () => {
    const wrapper = await mountInApp(DefaultLayout)

    await vi.waitFor(() => expect(activityGet.calls).toHaveLength(1))
    await flushPromises()

    expect(dot(wrapper)).toBeNull()
  })

  it('does not ask for activity when nobody is logged in', async () => {
    useUserSession().session.value = {}
    await mountInApp(DefaultLayout)
    await flushPromises()

    expect(activityGet.calls).toHaveLength(0)
  })
})
