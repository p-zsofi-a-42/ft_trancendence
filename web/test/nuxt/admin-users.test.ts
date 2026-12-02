import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import UsersPage from '../../app/pages/admin/users.vue'
import adminMiddleware from '../../app/middleware/admin'
import { mockEndpoint } from '../helpers/endpoints'
import { clickButton, clickRowButton, inputByLabel, queryButton, rowWithText, setInput } from '../helpers/forms'
import { mountInApp } from '../helpers/mount'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)

const user = (id: number, name: string, role = 'user') => ({
  id: String(id), name, email: `${name}@example.com`, role, totpEnabled: id % 2 === 0, createdAt: '2026-01-02T00:00:00Z',
})
const alice = user(1, 'alice', 'admin')
const bob = user(2, 'bob')

const listGet = mockEndpoint('/api/admin/users', 'GET', { items: [alice, bob], total: 2, page: 1, pageSize: 10 })
const detailGet = mockEndpoint('/api/admin/users/2', 'GET', bob)
const detailPatch = mockEndpoint('/api/admin/users/2', 'PATCH')
const detailDelete = mockEndpoint('/api/admin/users/2', 'DELETE')
const endpoints = [listGet, detailGet, detailPatch, detailDelete]

const lastQuery = () => listGet.calls[listGet.calls.length - 1]!.query

async function mountUsers(route = '/admin/users') {
  const wrapper = await mountInApp(UsersPage, { route })
  await vi.waitFor(() => expect(listGet.calls.length).toBeGreaterThan(0))
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  clearNuxtData()
  endpoints.forEach(e => e.reset())
  navigateToMock.mockClear()
})

afterEach(async () => {
  vi.unstubAllGlobals()
  // The page updates the URL after each load; let that finish so it cannot leak into the next test's route
  await new Promise(resolve => setTimeout(resolve, 30))
})

describe('admin route middleware', () => {
  const run = () => (adminMiddleware as unknown as () => unknown)()

  it('sends anonymous visitors to the login page', () => {
    useUserSession().session.value = null
    run()

    expect(navigateToMock).toHaveBeenCalledWith('/login')
  })

  it('sends logged-in non-admins to the home page', () => {
    useUserSession().session.value = { user: { id: '2', name: 'bob', role: 'user' } }
    run()

    expect(navigateToMock).toHaveBeenCalledWith('/')
  })

  it('lets admins through', () => {
    useUserSession().session.value = { user: { id: '1', name: 'alice', role: 'admin' } }
    run()

    expect(navigateToMock).not.toHaveBeenCalled()
  })
})

describe('admin users page', () => {
  describe('listing', () => {
    it('loads the first page with the default page size', async () => {
      await mountUsers()

      expect(lastQuery()).toEqual({ page: '1', pageSize: '10', sort: 'id', order: 'asc' })
    })

    it('shows the users with their role and 2FA status', async () => {
      const wrapper = await mountUsers()

      const row = rowWithText(wrapper.element, 'bob')
      expect(row.textContent).toContain('bob@example.com')
      expect(row.textContent).toContain('user')
      expect(row.textContent).toContain('On')
      expect(rowWithText(wrapper.element, 'alice').textContent).toContain('Off')
      expect(wrapper.text()).toContain('Page 1 of 1 · 2 users')
    })

    it('shows an empty state', async () => {
      listGet.respond({ items: [], total: 0, page: 1, pageSize: 10 })
      const wrapper = await mountUsers()

      expect(wrapper.text()).toContain('No users found')
    })

    it('shows an error when the users cannot be loaded', async () => {
      listGet.fail(500, 'Boom')
      const wrapper = await mountUsers()

      await vi.waitFor(() => expect(wrapper.text()).toContain('Could not load users.'))
    })

    it('starts from the filters in the URL', async () => {
      await mountUsers('/admin/users?q=bo&role=admin&totpEnabled=true&sort=name&order=desc&page=2&pageSize=20&createdFrom=2026-01-01')

      expect(lastQuery()).toEqual({
        page: '2', pageSize: '20', q: 'bo', role: 'admin', totpEnabled: 'true', sort: 'name', order: 'desc', createdFrom: '2026-01-01',
      })
    })

    it('falls back to the default page size for an unsupported value', async () => {
      await mountUsers('/admin/users?pageSize=7&page=abc')

      expect(lastQuery()).toMatchObject({ page: '1', pageSize: '10' })
    })
  })

  describe('filtering', () => {
    it('searches by name from the first page', async () => {
      const wrapper = await mountUsers('/admin/users?page=2')
      await setInput(wrapper.element.querySelector('input[placeholder="Search by name"]') as HTMLInputElement, 'bo')
      await clickButton(wrapper.element, 'Search')

      await vi.waitFor(() => expect(lastQuery()).toMatchObject({ q: 'bo', page: '1' }))
    })

    it('clears every filter on reset', async () => {
      const wrapper = await mountUsers('/admin/users?q=bo&role=admin&sort=name&order=desc')
      await clickButton(wrapper.element, 'Reset')

      await vi.waitFor(() => expect(lastQuery()).toEqual({ page: '1', pageSize: '10', sort: 'id', order: 'asc' }))
    })
  })

  describe('pagination', () => {
    it('disables Previous on the first page and Next on the last', async () => {
      const wrapper = await mountUsers()

      expect(queryButton(wrapper.element, 'Previous')?.disabled).toBe(true)
      expect(queryButton(wrapper.element, 'Next')?.disabled).toBe(true)
    })

    it('moves between pages', async () => {
      listGet.respond({ items: [alice], total: 25, page: 1, pageSize: 10 })
      const wrapper = await mountUsers()
      expect(wrapper.text()).toContain('Page 1 of 3 · 25 users')

      await clickButton(wrapper.element, 'Next')
      await vi.waitFor(() => expect(lastQuery()).toMatchObject({ page: '2' }))
      await vi.waitFor(() => expect(queryButton(wrapper.element, 'Previous')?.disabled).toBe(false))

      await clickButton(wrapper.element, 'Previous')
      await vi.waitFor(() => expect(lastQuery()).toMatchObject({ page: '1' }))
    })

    it('changes the page size and returns to the first page', async () => {
      const wrapper = await mountUsers('/admin/users?page=2')
      const select = wrapper.element.querySelector('select') as HTMLSelectElement
      select.value = '50'
      select.dispatchEvent(new Event('change', { bubbles: true }))

      await vi.waitFor(() => expect(lastQuery()).toMatchObject({ page: '1', pageSize: '50' }))
    })

    it('steps back to the last page when the requested page is empty', async () => {
      listGet.respond((event) => {
        const page = Number(new URL(event.node.req.url ?? '', 'http://x').searchParams.get('page'))
        return page > 2 ? { items: [], total: 15, page, pageSize: 10 } : { items: [alice], total: 15, page, pageSize: 10 }
      })
      const wrapper = await mountUsers('/admin/users?page=5')

      await vi.waitFor(() => expect(lastQuery()).toMatchObject({ page: '2' }))
      await vi.waitFor(() => expect(wrapper.text()).toContain('Page 2 of 2 · 15 users'))
    })
  })

  describe('editing', () => {
    async function openEditor() {
      const wrapper = await mountUsers()
      await clickRowButton(wrapper.element, 'bob', 'View')
      await vi.waitFor(() => expect(document.body.textContent).toContain('Edit user'))
      return wrapper
    }

    it('loads the user into the form', async () => {
      await openEditor()

      expect(inputByLabel(document.body, 'Name').value).toBe('bob')
      expect(inputByLabel(document.body, 'Email').value).toBe('bob@example.com')
    })

    it('reports a user that cannot be loaded and does not open the editor', async () => {
      detailGet.fail(404, 'Not found')
      const wrapper = await mountUsers()
      await clickRowButton(wrapper.element, 'bob', 'View')

      await vi.waitFor(() => expect(wrapper.text()).toContain('Could not load user.'))
      expect(document.body.textContent).not.toContain('Edit user')
    })

    it('saves the changes and reloads the list', async () => {
      await openEditor()
      const listCalls = listGet.calls.length
      await setInput(inputByLabel(document.body, 'Name'), 'bobby')
      await clickButton(document.body, 'Save')

      await vi.waitFor(() => expect(detailPatch.calls.map(c => c.body)).toEqual([
        { name: 'bobby', email: 'bob@example.com', role: 'user' },
      ]))
      await vi.waitFor(() => expect(listGet.calls.length).toBe(listCalls + 1))
      await vi.waitFor(() => expect(document.body.textContent).not.toContain('Edit user'))
    })

    it('keeps the editor open and shows an error when saving fails', async () => {
      detailPatch.fail(409, 'Conflict')
      await openEditor()
      await clickButton(document.body, 'Save')

      await vi.waitFor(() => expect(document.body.textContent).toContain('Could not save changes.'))
      expect(document.body.textContent).toContain('Edit user')
    })

    it('discards the changes on cancel', async () => {
      await openEditor()
      await setInput(inputByLabel(document.body, 'Name'), 'changed')
      await clickButton(document.body, 'Cancel')

      await vi.waitFor(() => expect(document.body.textContent).not.toContain('Edit user'))
      expect(detailPatch.calls).toHaveLength(0)
    })
  })

  describe('deleting', () => {
    it('asks for confirmation and does nothing when declined', async () => {
      const confirm = vi.fn(() => false)
      vi.stubGlobal('confirm', confirm)
      const wrapper = await mountUsers()
      await clickRowButton(wrapper.element, 'bob', 'Delete')

      expect(confirm).toHaveBeenCalled()
      expect(detailDelete.calls).toHaveLength(0)
    })

    it('deletes the user when confirmed and reloads the list', async () => {
      vi.stubGlobal('confirm', vi.fn(() => true))
      const wrapper = await mountUsers()
      const listCalls = listGet.calls.length
      await clickRowButton(wrapper.element, 'bob', 'Delete')

      await vi.waitFor(() => expect(detailDelete.calls).toHaveLength(1))
      await vi.waitFor(() => expect(listGet.calls.length).toBe(listCalls + 1))
    })

    it('shows an error when deleting fails', async () => {
      vi.stubGlobal('confirm', vi.fn(() => true))
      detailDelete.fail(500, 'Boom')
      const wrapper = await mountUsers()
      await clickRowButton(wrapper.element, 'bob', 'Delete')

      await vi.waitFor(() => expect(wrapper.text()).toContain('Could not delete user.'))
    })
  })
})
