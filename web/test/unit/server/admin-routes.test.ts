import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asUser, installNitroGlobals, lastServiceCall, loadRoute, makeEvent, mocks, resetMocks } from './harness'

beforeAll(installNitroGlobals)
beforeEach(() => {
  resetMocks()
  mocks.callUserService.mockResolvedValue({ ok: true })
})

const admin = () => asUser({ id: '1', role: 'admin' })

describe.each([
  ['admin/users/index.get.ts', {}],
  ['admin/users/[id].get.ts', { params: { id: '2' } }],
  ['admin/users/[id].patch.ts', { params: { id: '2' }, body: { role: 'admin' } }],
  ['admin/users/[id].delete.ts', { params: { id: '2' } }],
])('%s access control', (route, input) => {
  it('lets admins through', async () => {
    await (await loadRoute(route))(makeEvent({ user: admin(), ...input }))

    expect(mocks.callUserService).toHaveBeenCalledTimes(1)
    expect(lastServiceCall().options.userId).toBe('1')
  })

  it('rejects anonymous requests', async () => {
    await expect((await loadRoute(route))(makeEvent({ ...input }))).rejects.toMatchObject({ statusCode: 401 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })

  it.each([['user'], [undefined], ['Admin'], ['administrator']])('rejects the role %j', async (role) => {
    const user = asUser({ role })

    await expect((await loadRoute(route))(makeEvent({ user, ...input }))).rejects.toMatchObject({ statusCode: 401 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })
})

describe('admin/users/index.get.ts', () => {
  const list = async (query: Record<string, unknown>) =>
    (await loadRoute('admin/users/index.get.ts'))(makeEvent({ user: admin(), query }))

  it('requests the list without a query when there are no filters', async () => {
    await list({})

    expect(lastServiceCall().path).toBe('/admin/users')
    expect(lastServiceCall().options.method).toBe('GET')
  })

  it('forwards the known filters', async () => {
    await list({
      q: 'bo', role: 'admin', totpEnabled: 'true', createdFrom: '2026-01-01', createdTo: '2026-02-01',
      sort: 'name', order: 'desc', page: '2', pageSize: '20',
    })

    const params = new URLSearchParams(lastServiceCall().path.split('?')[1])
    expect(Object.fromEntries(params)).toEqual({
      q: 'bo', role: 'admin', totpEnabled: 'true', createdFrom: '2026-01-01', createdTo: '2026-02-01',
      sort: 'name', order: 'desc', page: '2', pageSize: '20',
    })
  })

  it('drops unknown, empty and repeated values', async () => {
    await list({ q: '', role: ['a', 'b'], sort: 'name', admin: 'true', page: '1' })

    expect(lastServiceCall().path).toBe('/admin/users?sort=name&page=1')
  })

  it('escapes values so they cannot add parameters', async () => {
    await list({ q: 'a&role=admin' })

    expect(lastServiceCall().path).toBe('/admin/users?q=a%26role%3Dadmin')
  })
})

describe('admin/users/[id]', () => {
  it('reads the user with the given id', async () => {
    await (await loadRoute('admin/users/[id].get.ts'))(makeEvent({ user: admin(), params: { id: '2' } }))

    expect(lastServiceCall().path).toBe('/admin/users/2')
    expect(lastServiceCall().options.method).toBe('GET')
  })

  it('updates the user with the request body', async () => {
    await (await loadRoute('admin/users/[id].patch.ts'))(
      makeEvent({ user: admin(), params: { id: '2' }, body: { name: 'bobby', role: 'admin' } }),
    )

    expect(lastServiceCall().path).toBe('/admin/users/2')
    expect(lastServiceCall().options.method).toBe('PATCH')
    expect(lastServiceCall().options.body).toEqual({ name: 'bobby', role: 'admin' })
  })

  it('deletes the user with the given id', async () => {
    await (await loadRoute('admin/users/[id].delete.ts'))(makeEvent({ user: admin(), params: { id: '2' } }))

    expect(lastServiceCall().path).toBe('/admin/users/2')
    expect(lastServiceCall().options.method).toBe('DELETE')
  })

  it.each([
    ['admin/users/[id].get.ts'],
    ['admin/users/[id].patch.ts'],
    ['admin/users/[id].delete.ts'],
  ])('%s encodes the id so it cannot change the path', async (route) => {
    await (await loadRoute(route))(makeEvent({ user: admin(), params: { id: '2/../1' }, body: {} }))

    expect(lastServiceCall().path).toBe('/admin/users/2%2F..%2F1')
  })
})
