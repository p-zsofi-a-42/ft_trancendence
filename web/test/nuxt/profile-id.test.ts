import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import profileById from '../../app/pages/profile/[id].vue'
import { mockEndpoint } from '../helpers/endpoints'
import { mountInApp } from '../helpers/mount'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))

mockNuxtImport('useRoute', () => () => ({ params: { id: '2' } }))
mockNuxtImport('navigateTo', () => navigateToMock)

const userGet = mockEndpoint('/api/users/2', 'GET', { id: '2', name: 'bob' })

async function mountProfile() {
  const wrapper = await mountInApp(profileById)
  await vi.waitFor(() => expect(userGet.calls.length).toBeGreaterThan(0))
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  clearNuxtData()
  userGet.reset()
  navigateToMock.mockClear()
  routerBack = vi.spyOn(useRouter(), 'back').mockImplementation(() => {})
  usePresence().onlineIds.value = []
})

let routerBack: ReturnType<typeof vi.spyOn>

describe('Profile of another user', () => {
  it('shows the name, the offline status and the information placeholder', async () => {
    const wrapper = await mountProfile()

    expect(wrapper.text()).toContain('bob')
    expect(wrapper.text()).toContain('Offline')
    expect(wrapper.text()).toContain('No further information')
  })

  it('shows the user as online when present', async () => {
    usePresence().onlineIds.value = ['2']
    const wrapper = await mountProfile()

    expect(wrapper.text()).toContain('Online')
  })

  it('tells that the profile is not available when the server answers 404', async () => {
    userGet.fail(404, 'User not found')
    const wrapper = await mountProfile()

    expect(wrapper.text()).toContain('Profile not available')
    expect(wrapper.text()).not.toContain('bob')
  })

  describe('back button', () => {
    const clickBack = (wrapper: Awaited<ReturnType<typeof mountProfile>>) =>
      Array.from(wrapper.element.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Back')!.click()

    it('goes back to the previous page when there is history', async () => {
      window.history.replaceState({ back: '/social' }, '')
      clickBack(await mountProfile())

      expect(routerBack).toHaveBeenCalledOnce()
      expect(navigateToMock).not.toHaveBeenCalled()
    })

    it('falls back to the social page when opened directly', async () => {
      window.history.replaceState({ back: null }, '')
      clickBack(await mountProfile())

      expect(navigateToMock).toHaveBeenCalledWith('/social')
      expect(routerBack).not.toHaveBeenCalled()
    })
  })
})
