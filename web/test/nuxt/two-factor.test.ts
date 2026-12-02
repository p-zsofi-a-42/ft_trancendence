import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import TwoFactAuth from '../../app/components/TwoFactAuth.vue'
import { mockEndpoint } from '../helpers/endpoints'
import { buttonByText, clickButton, inputByLabel, queryButton, setInput } from '../helpers/forms'
import { mountInApp } from '../helpers/mount'

// The QR image is irrelevant here and generating it needs browser canvas APIs.
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,QR') } }))

const profileGet = mockEndpoint('/api/auth/profile', 'GET', { totpEnabled: false })
const setupPost = mockEndpoint('/api/auth/totp/setup', 'POST', { secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/x' })
const enablePost = mockEndpoint('/api/auth/totp/enable', 'POST', { recoveryCodes: ['aaaa-1111', 'bbbb-2222'] })
const disablePost = mockEndpoint('/api/auth/totp/disable', 'POST')
const endpoints = [profileGet, setupPost, enablePost, disablePost]

// Accounts without a password (OAuth only) are not asked for one.
async function mountTwoFact(totpEnabled = false, hasPassword = false) {
  profileGet.respond({ totpEnabled, hasPassword })
  const wrapper = await mountInApp(TwoFactAuth)
  await vi.waitFor(() => expect(wrapper.text()).toContain('Two-factor authentication'))
  return wrapper
}

const body = () => document.body

describe('Two-factor authentication settings', () => {
  beforeEach(() => {
    clearNuxtData()
    endpoints.forEach(e => e.reset())
  })

  it('offers to enable 2FA when it is off', async () => {
    const wrapper = await mountTwoFact(false)

    expect(queryButton(wrapper.element, 'Enable')).toBeTruthy()
    expect(queryButton(wrapper.element, 'Disable')).toBeNull()
  })

  it('offers to disable 2FA when it is on', async () => {
    const wrapper = await mountTwoFact(true)

    expect(wrapper.text()).toContain('Enabled')
    expect(queryButton(wrapper.element, 'Disable')).toBeTruthy()
    expect(queryButton(wrapper.element, 'Enable')).toBeNull()
  })

  describe('disabling', () => {
    const confirm = () => clickButton(body(), 'Disable two-factor authentication')

    it('asks for confirmation instead of disabling right away', async () => {
      const wrapper = await mountTwoFact(true, true)
      await clickButton(wrapper.element, 'Disable')

      await vi.waitFor(() => expect(body().textContent).toContain('Confirm it is you'))
      expect(disablePost.calls).toHaveLength(0)
    })

    it('sends the password and the code, then shows 2FA as off', async () => {
      const wrapper = await mountTwoFact(true, true)
      await clickButton(wrapper.element, 'Disable')
      await setInput(inputByLabel(body(), 'Password'), 'correct horse')
      await setInput(inputByLabel(body(), 'Authenticator or recovery code'), '123456')
      await confirm()

      await vi.waitFor(() => expect(queryButton(wrapper.element, 'Enable')).toBeTruthy())
      expect(disablePost.calls.map(c => c.body)).toEqual([{ password: 'correct horse', code: '123456' }])
    })

    it('does not ask accounts without a password for one', async () => {
      const wrapper = await mountTwoFact(true, false)
      await clickButton(wrapper.element, 'Disable')
      await vi.waitFor(() => expect(body().textContent).toContain('Confirm it is you'))
      await setInput(inputByLabel(body(), 'Authenticator or recovery code'), '123456')
      await confirm()

      await vi.waitFor(() => expect(disablePost.calls).toHaveLength(1))
      expect(Array.from(body().querySelectorAll('label')).some(l => l.textContent?.startsWith('Password'))).toBe(false)
      expect(disablePost.calls[0]!.body).toEqual({ code: '123456' })
    })

    it('does not call the server without a code', async () => {
      const wrapper = await mountTwoFact(true, true)
      await clickButton(wrapper.element, 'Disable')
      await setInput(inputByLabel(body(), 'Password'), 'correct horse')
      await confirm()

      await vi.waitFor(() => expect(body().textContent).toContain('Enter a code'))
      expect(disablePost.calls).toHaveLength(0)
    })

    it('does not call the server without a password when the account has one', async () => {
      const wrapper = await mountTwoFact(true, true)
      await clickButton(wrapper.element, 'Disable')
      await setInput(inputByLabel(body(), 'Authenticator or recovery code'), '123456')
      await confirm()

      await vi.waitFor(() => expect(body().textContent).toContain('Password is required'))
      expect(disablePost.calls).toHaveLength(0)
    })

    it('shows the reason and stays enabled when the server refuses', async () => {
      disablePost.fail(400, 'Password is incorrect')
      const wrapper = await mountTwoFact(true, true)
      await clickButton(wrapper.element, 'Disable')
      await setInput(inputByLabel(body(), 'Password'), 'wrong')
      await setInput(inputByLabel(body(), 'Authenticator or recovery code'), '123456')
      await confirm()

      await vi.waitFor(() => expect(body().textContent).toContain('Password is incorrect'))
      expect(queryButton(wrapper.element, 'Disable')).toBeTruthy()
      expect(queryButton(wrapper.element, 'Enable')).toBeNull()
    })
  })

  describe('setup wizard', () => {
    async function openWizard() {
      const wrapper = await mountTwoFact(false)
      await clickButton(wrapper.element, 'Enable')
      await vi.waitFor(() => expect(body().querySelector('img[alt="TOTP QR code"]')).toBeTruthy())
      return wrapper
    }

    it('asks accounts with a password to confirm it before creating a secret', async () => {
      const wrapper = await mountTwoFact(false, true)
      await clickButton(wrapper.element, 'Enable')
      await vi.waitFor(() => expect(body().textContent).toContain('Confirm your password'))
      expect(setupPost.calls).toHaveLength(0)

      await setInput(inputByLabel(body(), 'Confirm your password'), 'correct horse')
      await clickButton(body(), 'Continue')

      await vi.waitFor(() => expect(body().querySelector('img[alt="TOTP QR code"]')).toBeTruthy())
      expect(setupPost.calls.map(c => c.body)).toEqual([{ password: 'correct horse' }])
    })

    it('stays on the password step and shows the error when the password is wrong', async () => {
      setupPost.fail(400, 'Password is incorrect')
      const wrapper = await mountTwoFact(false, true)
      await clickButton(wrapper.element, 'Enable')
      await vi.waitFor(() => expect(body().textContent).toContain('Confirm your password'))
      await setInput(inputByLabel(body(), 'Confirm your password'), 'wrong')
      await clickButton(body(), 'Continue')

      await vi.waitFor(() => expect(body().textContent).toContain('Password is incorrect'))
      expect(body().querySelector('img[alt="TOTP QR code"]')).toBeNull()
    })

    async function toConfirmStep() {
      const wrapper = await openWizard()
      await clickButton(body(), 'Continue')
      return wrapper
    }

    it('requests a new secret and shows the QR code and the secret', async () => {
      await openWizard()

      expect(setupPost.calls).toHaveLength(1)
      expect(body().querySelector('img[alt="TOTP QR code"]')?.getAttribute('src')).toBe('data:image/png;base64,QR')
      const secret = Array.from(body().querySelectorAll('input')).find(i => i.readOnly)
      expect(secret?.value).toBe('JBSWY3DPEHPK3PXP')
    })

    it('goes back from the confirmation step to the QR step', async () => {
      await toConfirmStep()
      expect(body().textContent).toContain('Enter the 6-digit code from your app')

      await clickButton(body(), 'Back')
      expect(body().querySelector('img[alt="TOTP QR code"]')).toBeTruthy()
    })

    it('shows an error and stays on the confirmation step when the code is wrong', async () => {
      enablePost.fail(400, 'Invalid code')
      await toConfirmStep()
      await setInput(body().querySelector('input[placeholder="123456"]') as HTMLInputElement, '000000')
      await clickButton(body(), 'Confirm')

      await vi.waitFor(() => expect(body().textContent).toContain('Invalid code'))
      expect(enablePost.calls.map(c => c.body)).toEqual([{ code: '000000' }])
      expect(body().textContent).not.toContain('They will not be shown again.')
    })

    it('shows the recovery codes once the code is confirmed and enables 2FA when done', async () => {
      const wrapper = await toConfirmStep()
      await setInput(body().querySelector('input[placeholder="123456"]') as HTMLInputElement, '123456')
      await clickButton(body(), 'Confirm')

      await vi.waitFor(() => expect(body().textContent).toContain('They will not be shown again.'))
      expect(enablePost.calls.map(c => c.body)).toEqual([{ code: '123456' }])
      expect(body().textContent).toContain('aaaa-1111')
      expect(body().textContent).toContain('bbbb-2222')

      await clickButton(body(), 'Done')
      await vi.waitFor(() => expect(queryButton(wrapper.element, 'Disable')).toBeTruthy())
      expect(wrapper.text()).toContain('Enabled')
    })

    it('does not enable 2FA when the wizard is closed before finishing', async () => {
      const wrapper = await toConfirmStep()
      body().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await vi.waitFor(() => expect(body().textContent).not.toContain('Enter the 6-digit code from your app'))

      expect(buttonByText(wrapper.element, 'Enable')).toBeTruthy()
    })
  })
})
