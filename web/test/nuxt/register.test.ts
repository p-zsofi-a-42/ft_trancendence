import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import register from '../../app/pages/register.vue'
import { mockEndpoint } from '../helpers/endpoints'
import { byPlaceholder, expectAccessibleError, expectInvalid, expectNoError, submitForm } from '../helpers/forms'

const { toastAdd, navigateToMock } = vi.hoisted(() => ({
  toastAdd: vi.fn(),
  navigateToMock: vi.fn(),
}))

mockNuxtImport('useToast', () => () => ({ add: toastAdd }))
mockNuxtImport('navigateTo', () => navigateToMock)

const nameSel = byPlaceholder('Enter your username')
const emailSel = byPlaceholder('Enter your email')
const passwordSel = byPlaceholder('Enter your password')
const confirmSel = byPlaceholder('Re-enter your password')

const registerApi = mockEndpoint('/api/auth/register', 'POST', { ok: true })

async function fill(wrapper: Awaited<ReturnType<typeof mountSuspended>>, values: Record<string, string>) {
  const selectors: Record<string, string> = {
    name: nameSel,
    email: emailSel,
    password: passwordSel,
    confirm: confirmSel,
  }
  for (const [key, value] of Object.entries(values)) {
    await wrapper.get(selectors[key]!).setValue(value)
  }
}

const valid = { name: 'new-user', email: 'new@example.com', password: 'password123', confirm: 'password123' }

describe('Register page', () => {
  beforeEach(() => {
    registerApi.reset()
    toastAdd.mockClear()
    navigateToMock.mockClear()
  })

  it('associates labels with all four controls', async () => {
    const wrapper = await mountSuspended(register)

    for (const [selector, labelText] of [
      [nameSel, 'Username'],
      [emailSel, 'Email'],
      [passwordSel, 'Password'],
      [confirmSel, 'Confirm password'],
    ] as const) {
      const id = wrapper.get(selector).attributes('id')
      expect(id).toBeTruthy()
      expect(wrapper.get(`label[for="${id}"]`).text()).toContain(labelText)
    }
  })

  it('reports every required field when submitted empty', async () => {
    const wrapper = await mountSuspended(register)
    await submitForm(wrapper)

    // name and email have no custom message for a missing value, so only the invalid state is asserted
    expectInvalid(wrapper, nameSel)
    expectInvalid(wrapper, emailSel)
    expectAccessibleError(wrapper, passwordSel, 'Password is required')
    expectAccessibleError(wrapper, confirmSel, 'Please confirm your password')
    expect(registerApi.calls).toHaveLength(0)
  })

  it('rejects a username shorter than four characters', async () => {
    const wrapper = await mountSuspended(register)
    await fill(wrapper, { ...valid, name: 'abc' })
    await submitForm(wrapper)

    expectAccessibleError(wrapper, nameSel, 'Name must be at least 4 characters')
    expect(registerApi.calls).toHaveLength(0)
  })

  it('rejects a username with spaces or other special characters, as the server does', async () => {
    const wrapper = await mountSuspended(register)
    await fill(wrapper, { ...valid, name: 'john doe' })
    await submitForm(wrapper)

    expectAccessibleError(wrapper, nameSel, 'Use letters, numbers, _ and - only')
    expect(registerApi.calls).toHaveLength(0)
  })

  it('rejects a malformed email', async () => {
    const wrapper = await mountSuspended(register)
    await fill(wrapper, { ...valid, email: 'not-an-email' })
    await submitForm(wrapper)

    expectAccessibleError(wrapper, emailSel, 'Invalid email')
    expect(registerApi.calls).toHaveLength(0)
  })

  it('rejects a password shorter than eight characters', async () => {
    const wrapper = await mountSuspended(register)
    await fill(wrapper, { ...valid, password: 'short', confirm: 'short' })
    await submitForm(wrapper)

    expectAccessibleError(wrapper, passwordSel, 'Must be at least 8 characters')
    expect(registerApi.calls).toHaveLength(0)
  })

  it('rejects mismatching passwords on the confirmation field only', async () => {
    const wrapper = await mountSuspended(register)
    await fill(wrapper, { ...valid, confirm: 'different123' })
    await submitForm(wrapper)

    expectAccessibleError(wrapper, confirmSel, 'Passwords do not match')
    expectNoError(wrapper, passwordSel)
    expect(registerApi.calls).toHaveLength(0)
  })

  it('sends name, email and password (without the confirmation) and redirects to login', async () => {
    const wrapper = await mountSuspended(register)
    await fill(wrapper, valid)
    await submitForm(wrapper)
    await flushPromises()

    expect(registerApi.calls.map(c => c.body)).toEqual([{ name: 'new-user', email: 'new@example.com', password: 'password123' }])
    expect(navigateToMock).toHaveBeenCalledWith('/login')
    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Registration successful', color: 'success' }),
    )
  })

  it('shows the server message and stays on the page when registration fails', async () => {
    registerApi.fail(409, 'Email already registered')
    const wrapper = await mountSuspended(register)
    await fill(wrapper, valid)
    await submitForm(wrapper)
    await flushPromises()

    expect(toastAdd).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Registration failed', description: 'Email already registered' }),
    )
    expect(navigateToMock).not.toHaveBeenCalled()
  })
})
