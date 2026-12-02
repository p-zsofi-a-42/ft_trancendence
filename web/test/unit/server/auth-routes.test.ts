import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asUser, installNitroGlobals, lastServiceCall, loadRoute, makeEvent, mocks, resetMocks } from './harness'

beforeAll(installNitroGlobals)
beforeEach(resetMocks)

describe('auth/register.post.ts', () => {
  it('forwards the registration without needing a session', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok' })
    const body = { name: 'newbie', email: 'n@example.com', password: 'password123' }
    const result = await (await loadRoute('auth/register.post.ts'))(makeEvent({ body }))

    expect(result).toEqual({ message: 'ok' })
    expect(lastServiceCall().path).toBe('/internal/register')
    expect(lastServiceCall().options.body).toEqual(body)
    expect(lastServiceCall().options.userId).toBeUndefined()
  })
})

describe('auth/login.post.ts', () => {
  const login = (init = {}) => loadRoute('auth/login.post.ts').then(h => h(makeEvent({ body: { login: 'alice', password: 'pw' }, ...init })))
  const serviceUser = { id: '7', name: 'alice', email: 'alice@example.com' }

  it('logs the user in and puts the role into the session', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok', user: serviceUser, totpRequired: false, role: 'admin' })
    const result = await login()

    expect(lastServiceCall().path).toBe('/internal/login')
    expect(lastServiceCall().options.body).toEqual({ login: 'alice', password: 'pw' })
    expect(mocks.setUserSession).toHaveBeenCalledWith(expect.anything(), { user: { ...serviceUser, role: 'admin' } })
    expect(result).toEqual({ message: 'Login successful', user: { ...serviceUser, role: 'admin' } })
  })

  it('keeps the user logged out and remembers them only on the server when 2FA is required', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok', user: serviceUser, totpRequired: true, role: 'user' })
    const result = await login()

    expect(result).toEqual({ message: 'TOTP verification required', totpRequired: true })
    expect(mocks.setUserSession).toHaveBeenCalledTimes(1)
    const [, session] = mocks.setUserSession.mock.calls[0]!
    expect(session).toEqual({ secure: { pendingTotpUserId: '7', pendingTotpAt: expect.any(Number) } })
    expect(session).not.toHaveProperty('user')
  })

  it('tells the user service which address the attempt came from, for its rate limit', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok', user: serviceUser, totpRequired: false, role: 'user' })
    await login({ headers: { 'x-test-ip': '203.0.113.9' } })

    expect(lastServiceCall().options).toMatchObject({ clientIp: '203.0.113.9' })
  })

  it('ends an existing session first', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok', user: serviceUser, totpRequired: false, role: 'user' })
    await login({ user: asUser({ id: '1' }) })

    expect(mocks.clearUserSession).toHaveBeenCalledTimes(1)
  })

  it('does not touch the session when there was none', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok', user: serviceUser, totpRequired: false, role: 'user' })
    await login()

    expect(mocks.clearUserSession).not.toHaveBeenCalled()
  })

  it('creates no session when the credentials are wrong', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 401, statusMessage: 'Invalid credentials' })

    await expect(login()).rejects.toMatchObject({ statusCode: 401 })
    expect(mocks.setUserSession).not.toHaveBeenCalled()
  })
})

describe('auth/logout.post.ts', () => {
  it('clears the session', async () => {
    const result = await (await loadRoute('auth/logout.post.ts'))(makeEvent({ user: asUser() }))

    expect(mocks.clearUserSession).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ message: 'Logged out successfully' })
  })
})

describe('auth/profile.patch.ts', () => {
  it('updates the profile and keeps the session in sync', async () => {
    mocks.callUserService.mockResolvedValue({ id: '7', name: 'alice2', email: null })
    const user = asUser()
    const result = await (await loadRoute('auth/profile.patch.ts'))(
      makeEvent({ user, body: { name: 'alice2', email: null, role: 'admin' } }),
    )

    expect(lastServiceCall().path).toBe('/users/me')
    expect(lastServiceCall().options).toEqual({ method: 'PATCH', body: { name: 'alice2', email: null }, userId: '7' })
    expect(mocks.setUserSession).toHaveBeenCalledWith(expect.anything(), { user: { ...user, name: 'alice2', email: null } })
    expect(result).toEqual({ id: '7', name: 'alice2', email: null })
  })

  it('leaves the session alone when the update fails', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 409, statusMessage: 'Taken' })

    await expect((await loadRoute('auth/profile.patch.ts'))(makeEvent({ user: asUser(), body: { name: 'x' } })))
      .rejects.toMatchObject({ statusCode: 409 })
    expect(mocks.setUserSession).not.toHaveBeenCalled()
  })

  it('tolerates a missing body', async () => {
    mocks.callUserService.mockResolvedValue({ id: '7', name: 'alice', email: 'a@b.c' })
    await (await loadRoute('auth/profile.patch.ts'))(makeEvent({ user: asUser() }))

    expect(lastServiceCall().options.body).toEqual({ name: undefined, email: undefined })
  })
})

describe('auth/password.patch.ts', () => {
  it('forwards only the password fields, updates the session email and returns the message only', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'Password saved', email: 'new@example.com' })
    const user = asUser({ email: null })
    const result = await (await loadRoute('auth/password.patch.ts'))(makeEvent({
      user,
      body: { currentPassword: 'old', newPassword: 'newpassword1', email: 'new@example.com', totpCode: '123456', role: 'admin' },
    }))

    expect(lastServiceCall().path).toBe('/users/me/password')
    expect(lastServiceCall().options).toEqual({
      method: 'PATCH',
      body: { currentPassword: 'old', newPassword: 'newpassword1', email: 'new@example.com', totpCode: '123456' },
      userId: '7',
    })
    expect(mocks.setUserSession).toHaveBeenCalledWith(expect.anything(), { user: { ...user, email: 'new@example.com' } })
    expect(result).toEqual({ message: 'Password saved' })
  })

  it('leaves the session alone when the password change fails', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 403, statusMessage: 'Wrong password' })

    await expect((await loadRoute('auth/password.patch.ts'))(makeEvent({ user: asUser(), body: {} })))
      .rejects.toMatchObject({ statusCode: 403 })
    expect(mocks.setUserSession).not.toHaveBeenCalled()
  })
})

describe('auth/account.delete.ts', () => {
  it('deletes the account with the confirmation and then clears the session', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'Deleted' })
    const result = await (await loadRoute('auth/account.delete.ts'))(
      makeEvent({ user: asUser(), body: { password: 'pw', totpCode: '123456', userId: '1' } }),
    )

    expect(lastServiceCall().path).toBe('/users/me')
    expect(lastServiceCall().options).toEqual({ method: 'DELETE', body: { password: 'pw', totpCode: '123456' }, userId: '7' })
    expect(mocks.clearUserSession).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ message: 'Deleted' })
  })

  it('keeps the session when the service refuses to delete', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 403, statusMessage: 'Wrong password' })

    await expect((await loadRoute('auth/account.delete.ts'))(makeEvent({ user: asUser(), body: { password: 'x' } })))
      .rejects.toMatchObject({ statusCode: 403 })
    expect(mocks.clearUserSession).not.toHaveBeenCalled()
  })

  it('rejects anonymous requests', async () => {
    await expect((await loadRoute('auth/account.delete.ts'))(makeEvent())).rejects.toMatchObject({ statusCode: 401 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })
})

describe.each([
  ['auth/totp/verify.post.ts', '/internal/totp/verify'],
  ['auth/totp/recovery.post.ts', '/internal/totp/recovery-code/consume'],
])('%s', (route, servicePath) => {
  const run = (init = {}) => loadRoute(route).then(h => h(makeEvent({ body: { code: '123456' }, ...init })))
  const fullUser = { id: '7', name: 'alice', email: 'a@b.c', role: 'admin' }
  const pending = (startedAgoMs = 0) => ({ pendingTotpUserId: '7', pendingTotpAt: Date.now() - startedAgoMs })

  it('answers 401 and does not call the service when there is no pending login', async () => {
    const event = makeEvent({ body: { code: '123456' } })
    const result = await (await loadRoute(route))(event)

    expect(event.status).toBe(401)
    expect(result).toEqual({ message: 'No pending TOTP verification' })
    expect(mocks.callUserService).not.toHaveBeenCalled()
    expect(mocks.replaceUserSession).not.toHaveBeenCalled()
  })

  it('refuses a pending login that is older than five minutes and drops it', async () => {
    const event = makeEvent({ body: { code: '123456' }, secure: pending(5 * 60 * 1000 + 1000) })
    await (await loadRoute(route))(event)

    expect(event.status).toBe(401)
    expect(mocks.callUserService).not.toHaveBeenCalled()
    expect(mocks.clearUserSession).toHaveBeenCalledTimes(1)
  })

  it('refuses a pending marker that has no timestamp', async () => {
    const event = makeEvent({ body: { code: '123456' }, secure: { pendingTotpUserId: '7' } })
    await (await loadRoute(route))(event)

    expect(event.status).toBe(401)
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })

  it('drops the pending login when the user service reports too many attempts', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 429, statusMessage: 'Too many attempts' })

    await expect(run({ secure: pending() })).rejects.toMatchObject({ statusCode: 429 })
    expect(mocks.clearUserSession).toHaveBeenCalledTimes(1)
    expect(mocks.replaceUserSession).not.toHaveBeenCalled()
  })

  it('does not accept a logged-in user without a pending marker', async () => {
    const event = makeEvent({ user: asUser(), body: { code: '123456' } })
    await (await loadRoute(route))(event)

    expect(event.status).toBe(401)
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })

  it('checks the code for the pending user and then logs them in', async () => {
    mocks.callUserService.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(fullUser)
    const result = await run({ secure: pending() })

    expect(mocks.callUserService.mock.calls[0]).toEqual([servicePath, { body: { code: '123456' }, userId: 7 }])
    expect(mocks.callUserService.mock.calls[1]).toEqual(['/users/me', { method: 'GET', userId: 7 }])
    expect(mocks.replaceUserSession).toHaveBeenCalledWith(expect.anything(), { user: fullUser })
    expect(result).toEqual({ message: 'Login successful', user: fullUser })
  })

  it('does not log in when the code is rejected', async () => {
    mocks.callUserService.mockRejectedValue({ statusCode: 401, statusMessage: 'Invalid code' })

    await expect(run({ secure: pending() })).rejects.toMatchObject({ statusCode: 401 })
    expect(mocks.replaceUserSession).not.toHaveBeenCalled()
  })
})

describe('auth/avatar.post.ts', () => {
  const MB = 1024 * 1024
  const png = Buffer.from('png-bytes')
  const upload = (init = {}) => loadRoute('auth/avatar.post.ts').then(h => h(makeEvent({ user: asUser(), ...init })))

  it('forwards the avatar file to the user service as multipart', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok' })
    await upload({
      headers: { 'content-length': '1000' },
      multipart: [{ name: 'avatar', data: png, type: 'image/png', filename: 'me.png' }],
    })

    const { path, options } = lastServiceCall()
    expect(path).toBe('/users/me/avatar')
    expect(options.method).toBe('POST')
    expect(options.userId).toBe('7')
    const file = (options.body as FormData).get('avatar') as File
    expect(file.name).toBe('me.png')
    expect(file.type).toBe('image/png')
    expect(Buffer.from(await file.arrayBuffer())).toEqual(png)
  })

  it('rejects a request that announces more than 2 MB plus form overhead', async () => {
    await expect(upload({ headers: { 'content-length': String(3 * MB) } })).rejects.toMatchObject({ statusCode: 413 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })

  it('rejects a file larger than 2 MB even if the announced size was small', async () => {
    await expect(upload({
      headers: { 'content-length': '1000' },
      multipart: [{ name: 'avatar', data: Buffer.alloc(2 * MB + 1) }],
    })).rejects.toMatchObject({ statusCode: 413 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })

  it('accepts a file of exactly 2 MB', async () => {
    mocks.callUserService.mockResolvedValue({ message: 'ok' })
    await upload({ multipart: [{ name: 'avatar', data: Buffer.alloc(2 * MB) }] })

    expect(mocks.callUserService).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['no multipart body', undefined],
    ['no avatar part', [{ name: 'other', data: png }]],
    ['an avatar part without data', [{ name: 'avatar' }]],
  ])('rejects %s', async (_label, multipart) => {
    await expect(upload({ multipart })).rejects.toMatchObject({ statusCode: 400 })
    expect(mocks.callUserService).not.toHaveBeenCalled()
  })

  it('rejects anonymous requests', async () => {
    await expect((await loadRoute('auth/avatar.post.ts'))(makeEvent({ multipart: [{ name: 'avatar', data: png }] })))
      .rejects.toMatchObject({ statusCode: 401 })
  })
})

describe('users/[id]/avatar.get.ts', () => {
  const get = (id: string, init = {}) =>
    loadRoute('users/[id]/avatar.get.ts').then(h => h(makeEvent({ user: asUser(), params: { id }, ...init })))

  it.each([['abc'], ['1/../2'], ['1.5'], ['-1'], [''], ['1 OR 1']])('rejects the id %j', async (id) => {
    await expect(get(id)).rejects.toMatchObject({ statusCode: 400 })
    expect(mocks.fetchUserServiceFile).not.toHaveBeenCalled()
  })

  it('serves the picture with its content type and without shared caching', async () => {
    mocks.fetchUserServiceFile.mockResolvedValue({ data: new TextEncoder().encode('img').buffer, type: 'image/webp' })
    const event = makeEvent({ user: asUser(), params: { id: '2' } })
    const result = await (await loadRoute('users/[id]/avatar.get.ts'))(event)

    expect(mocks.fetchUserServiceFile).toHaveBeenCalledWith('/users/2/avatar', '7')
    expect(event.responseHeaders['content-type']).toBe('image/webp')
    expect(event.responseHeaders['cache-control']).toBe('private, no-cache')
    expect((result as Buffer).toString()).toBe('img')
  })

  it('redirects to the default avatar when the user has none', async () => {
    mocks.fetchUserServiceFile.mockResolvedValue(null)

    expect(await get('2')).toEqual({ redirect: '/avatars/default.svg', status: 302 })
  })

  it('rejects anonymous requests', async () => {
    await expect((await loadRoute('users/[id]/avatar.get.ts'))(makeEvent({ params: { id: '2' } })))
      .rejects.toMatchObject({ statusCode: 401 })
    expect(mocks.fetchUserServiceFile).not.toHaveBeenCalled()
  })
})
