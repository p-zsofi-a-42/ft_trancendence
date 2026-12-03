import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import login from '../../app/pages/login.vue'
import { mockEndpoint } from '../helpers/endpoints'
import { byPlaceholder, expectAccessibleError, submitForm } from '../helpers/forms'

const { toastAdd, navigateToMock } = vi.hoisted(() => ({
  toastAdd: vi.fn(),
  navigateToMock: vi.fn(),
}))

mockNuxtImport('useToast', () => () => ({ add: toastAdd }))
mockNuxtImport('navigateTo', () => navigateToMock)

const loginPost = mockEndpoint('/api/auth/login', 'POST', { message: 'Login successful', user: { id: '1' } })
const verifyPost = mockEndpoint('/api/auth/totp/verify', 'POST')
const recoveryPost = mockEndpoint('/api/auth/totp/recovery', 'POST')
const sessionGet = mockEndpoint('/api/_auth/session', 'GET', {})
const endpoints = [loginPost, verifyPost, recoveryPost, sessionGet]

const loginSel = byPlaceholder('Enter your username or email')
const passwordSel = byPlaceholder('Enter your password')
const codeSel = byPlaceholder('123456')

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>

async function submitCredentials(wrapper: Wrapper, loginValue = 'alice', password = 'password123') {
  await wrapper.get(loginSel).setValue(loginValue)
  await wrapper.get(passwordSel).setValue(password)
  await submitForm(wrapper)
}

const toasted = (match: Record<string, string>) =>
  vi.waitFor(() => expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining(match)))

describe('Login submission', () => {
  beforeEach(() => {
    clearNuxtData()
    endpoints.forEach(e => e.reset())
    toastAdd.mockClear()
    navigateToMock.mockClear()
  })

  it('does not call the server when the form is invalid', async () => {
    const wrapper = await mountSuspended(login)
    await submitForm(wrapper)

    expect(loginPost.calls).toHaveLength(0)
  })

  it('sends the credentials, refreshes the session and opens the profile', async () => {
    const wrapper = await mountSuspended(login)
    await submitCredentials(wrapper, 'alice@example.com')

    await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('/profile'))
    expect(loginPost.calls.map(c => c.body)).toEqual([{ login: 'alice@example.com', password: 'password123' }])
    expect(sessionGet.calls).toHaveLength(1)
  })

  it('shows the server message and stays on the page when the login fails', async () => {
    loginPost.fail(401, 'Invalid credentials')
    const wrapper = await mountSuspended(login)
    await submitCredentials(wrapper)

    await toasted({ title: 'Login failed', description: 'Invalid credentials' })
    expect(navigateToMock).not.toHaveBeenCalled()
  })

  it('has a link to the registration page', async () => {
    const wrapper = await mountSuspended(login)

    expect(wrapper.get('a[href="/register"]').text()).toContain('Sign Up')
  })

  describe('two-factor authentication', () => {
    async function reachTotpStep() {
      loginPost.respond({ message: 'TOTP verification required', totpRequired: true })
      const wrapper = await mountSuspended(login)
      await submitCredentials(wrapper)
      await flushPromises()
      return wrapper
    }

    it('asks for a code instead of logging in when the account has 2FA', async () => {
      const wrapper = await reachTotpStep()

      expect(wrapper.text()).toContain('Two-factor authentication')
      expect(wrapper.find(codeSel).exists()).toBe(true)
      expect(wrapper.find(passwordSel).exists()).toBe(false)
      expect(navigateToMock).not.toHaveBeenCalled()
    })

    it('starts at the code step after an OAuth login that requires 2FA', async () => {
      const wrapper = await mountSuspended(login, { route: '/login?totp=required' })

      expect(wrapper.text()).toContain('Two-factor authentication')
      expect(wrapper.find(loginSel).exists()).toBe(false)
    })

    it('rejects a code shorter than six characters', async () => {
      const wrapper = await reachTotpStep()
      await wrapper.get(codeSel).setValue('123')
      await submitForm(wrapper)

      expectAccessibleError(wrapper, codeSel, 'Enter the code')
      expect(verifyPost.calls).toHaveLength(0)
    })

    it('verifies the authenticator code and opens the profile', async () => {
      const wrapper = await reachTotpStep()
      await wrapper.get(codeSel).setValue('123456')
      await submitForm(wrapper)

      await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('/profile'))
      expect(verifyPost.calls.map(c => c.body)).toEqual([{ code: '123456' }])
      expect(recoveryPost.calls).toHaveLength(0)
    })

    it('shows the server message when the code is wrong', async () => {
      verifyPost.fail(401, 'Invalid code')
      const wrapper = await reachTotpStep()
      await wrapper.get(codeSel).setValue('000000')
      await submitForm(wrapper)

      await toasted({ title: 'Verification failed', description: 'Invalid code' })
      expect(navigateToMock).not.toHaveBeenCalled()
    })

    it('switches to a recovery code, which is sent to the recovery endpoint', async () => {
      const wrapper = await reachTotpStep()
      expect(wrapper.text()).toContain('Enter the 6-digit code from your authenticator app.')

      await wrapper.get('button:not([type="submit"])').trigger('click')
      expect(wrapper.text()).toContain('Enter one of your recovery codes.')
      expect(wrapper.text()).toContain('Use authenticator code instead')

      await wrapper.get(codeSel).setValue('abcd-efgh-ijkl')
      await submitForm(wrapper)

      await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('/profile'))
      expect(recoveryPost.calls.map(c => c.body)).toEqual([{ code: 'abcd-efgh-ijkl' }])
      expect(verifyPost.calls).toHaveLength(0)
    })
  })
})
