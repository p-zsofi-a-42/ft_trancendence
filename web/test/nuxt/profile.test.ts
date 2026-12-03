import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearNuxtData } from '#app'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import profile from '../../app/pages/profile/index.vue'
import { mockEndpoint } from '../helpers/endpoints'
import { mountInApp } from '../helpers/mount'
import { buttonByText, clickButton, inputByLabel, queryButton, queryInputByLabel, setInput } from '../helpers/forms'

const { toastAdd, navigateToMock } = vi.hoisted(() => ({
  toastAdd: vi.fn(),
  navigateToMock: vi.fn(),
}))

mockNuxtImport('useToast', () => () => ({ add: toastAdd }))
mockNuxtImport('navigateTo', () => navigateToMock)

// Handlers run after awaited requests, so outcomes are awaited instead of read right after the click.
const toasted = (match: Record<string, string>) =>
  vi.waitFor(() => expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining(match)))

const baseUser = { id: '7', name: 'alice', email: 'alice@example.com', totpEnabled: false, hasPassword: true }

const profileGet = mockEndpoint('/api/auth/profile', 'GET', baseUser)
const profilePatch = mockEndpoint('/api/auth/profile', 'PATCH')
const passwordPatch = mockEndpoint('/api/auth/password', 'PATCH')
const accountDelete = mockEndpoint('/api/auth/account', 'DELETE')
const accountsGet = mockEndpoint('/api/auth/oauth/accounts', 'GET', [] as string[])
const unlinkPost = mockEndpoint('/api/auth/oauth/unlink', 'POST')
const avatarPost = mockEndpoint('/api/auth/avatar', 'POST')
const sessionGet = mockEndpoint('/api/_auth/session', 'GET')
const sessionDelete = mockEndpoint('/api/_auth/session', 'DELETE')
const endpoints = [profileGet, profilePatch, passwordPatch, accountDelete, accountsGet, unlinkPost, avatarPost, sessionGet, sessionDelete]

async function mountProfile(user: Partial<typeof baseUser> = {}, linked: string[] = []) {
  profileGet.respond({ ...baseUser, ...user })
  accountsGet.respond(linked)
  const wrapper = await mountInApp(profile)
  await flushPromises()
  return wrapper
}

// The Nuxt tooltip showing a field error is teleported, so the text is read from the whole document.
const pageText = () => document.body.textContent ?? ''

describe('Profile page', () => {
  beforeEach(() => {
    clearNuxtData()
    endpoints.forEach(e => e.reset())
    toastAdd.mockClear()
    navigateToMock.mockClear()
  })

  it('redirects to the login page when the profile cannot be loaded', async () => {
    profileGet.fail(401, 'Unauthorized')
    await mountInApp(profile)
    await flushPromises()

    expect(navigateToMock).toHaveBeenCalledWith('/login')
  })

  it('shows the name and email of the user', async () => {
    const wrapper = await mountProfile()

    expect(wrapper.text()).toContain('alice')
    expect(wrapper.text()).toContain('alice@example.com')
  })

  describe('editing', () => {
    it('prefills the form and saves the changes', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Edit profile')

      const name = inputByLabel(wrapper.element, 'Username')
      expect(name.value).toBe('alice')
      expect(inputByLabel(wrapper.element, 'Email').value).toBe('alice@example.com')

      await setInput(name, 'alice-new')
      await clickButton(wrapper.element, 'Save')

      expect(profilePatch.calls.map(c => c.body)).toEqual([{ name: 'alice-new', email: 'alice@example.com' }])
      await toasted({ title: 'Profile updated' })
      expect(queryButton(wrapper.element, 'Edit profile')).toBeTruthy()
    })

    it('sends a null email when the email field is cleared', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Edit profile')
      await setInput(inputByLabel(wrapper.element, 'Email'), '')
      await clickButton(wrapper.element, 'Save')

      expect(profilePatch.calls.map(c => c.body)).toEqual([{ name: 'alice', email: null }])
    })

    it('does not send a username shorter than four characters', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Edit profile')
      await setInput(inputByLabel(wrapper.element, 'Username'), 'abc')
      await clickButton(wrapper.element, 'Save')

      expect(profilePatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Name must be at least 4 characters')
    })

    it('does not send a username with spaces or other special characters', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Edit profile')
      await setInput(inputByLabel(wrapper.element, 'Username'), 'alice smith')
      await clickButton(wrapper.element, 'Save')

      expect(profilePatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Use letters, numbers, _ and - only')
    })

    it('does not send a malformed email', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Edit profile')
      await setInput(inputByLabel(wrapper.element, 'Email'), 'nope')
      await clickButton(wrapper.element, 'Save')

      expect(profilePatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Invalid email')
    })

    it('shows the server message and keeps the form open when saving fails', async () => {
      profilePatch.fail(409, 'Username already taken')
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Edit profile')
      await clickButton(wrapper.element, 'Save')

      await toasted({ title: 'Update failed', description: 'Username already taken' })
      expect(queryButton(wrapper.element, 'Save')).toBeTruthy()
    })

    it('leaves edit mode on cancel without saving', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Edit profile')
      await clickButton(wrapper.element, 'Cancel')

      expect(queryButton(wrapper.element, 'Edit profile')).toBeTruthy()
      expect(profilePatch.calls).toHaveLength(0)
    })
  })

  describe('password', () => {
    it('asks for the current password when the account already has one', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Change password')

      expect(queryInputByLabel(wrapper.element, 'Current password')).toBeTruthy()
      expect(queryInputByLabel(wrapper.element, 'Email')).toBeNull()
      expect(queryInputByLabel(wrapper.element, 'Authenticator code')).toBeNull()
    })

    it('requires the current password', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Change password')
      await setInput(inputByLabel(wrapper.element, 'New password'), 'newpassword1')
      await setInput(inputByLabel(wrapper.element, 'Confirm new password'), 'newpassword1')
      await clickButton(wrapper.element, 'Save password')

      expect(passwordPatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Current password is required')
    })

    it('rejects a new password shorter than eight characters', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Change password')
      await setInput(inputByLabel(wrapper.element, 'Current password'), 'oldpassword')
      await setInput(inputByLabel(wrapper.element, 'New password'), 'short')
      await setInput(inputByLabel(wrapper.element, 'Confirm new password'), 'short')
      await clickButton(wrapper.element, 'Save password')

      expect(passwordPatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Must be at least 8 characters')
    })

    it('rejects a mismatching confirmation', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Change password')
      await setInput(inputByLabel(wrapper.element, 'Current password'), 'oldpassword')
      await setInput(inputByLabel(wrapper.element, 'New password'), 'newpassword1')
      await setInput(inputByLabel(wrapper.element, 'Confirm new password'), 'newpassword2')
      await clickButton(wrapper.element, 'Save password')

      expect(passwordPatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Passwords do not match')
    })

    it('changes the password and closes the form', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Change password')
      await setInput(inputByLabel(wrapper.element, 'Current password'), 'oldpassword')
      await setInput(inputByLabel(wrapper.element, 'New password'), 'newpassword1')
      await setInput(inputByLabel(wrapper.element, 'Confirm new password'), 'newpassword1')
      await clickButton(wrapper.element, 'Save password')

      expect(passwordPatch.calls.map(c => c.body)).toEqual([
        { currentPassword: 'oldpassword', newPassword: 'newpassword1', email: '', totpCode: '' },
      ])
      await toasted({ title: 'Password saved' })
      expect(queryButton(wrapper.element, 'Change password')).toBeTruthy()
    })

    it('shows the server message when the password change fails', async () => {
      passwordPatch.fail(403, 'Current password is incorrect')
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Change password')
      await setInput(inputByLabel(wrapper.element, 'Current password'), 'wrongpassword')
      await setInput(inputByLabel(wrapper.element, 'New password'), 'newpassword1')
      await setInput(inputByLabel(wrapper.element, 'Confirm new password'), 'newpassword1')
      await clickButton(wrapper.element, 'Save password')

      await toasted({ title: 'Password update failed', description: 'Current password is incorrect' })
    })

    it('requires an authenticator code when 2FA is enabled', async () => {
      const wrapper = await mountProfile({ totpEnabled: true })
      await clickButton(wrapper.element, 'Change password')
      await setInput(inputByLabel(wrapper.element, 'Current password'), 'oldpassword')
      await setInput(inputByLabel(wrapper.element, 'New password'), 'newpassword1')
      await setInput(inputByLabel(wrapper.element, 'Confirm new password'), 'newpassword1')
      await clickButton(wrapper.element, 'Save password')

      expect(passwordPatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Authenticator code is required')
    })

    it('lets an account without a password set one and asks for an email when it has none', async () => {
      const wrapper = await mountProfile({ hasPassword: false, email: '' })
      await clickButton(wrapper.element, 'Set password')

      expect(queryInputByLabel(wrapper.element, 'Current password')).toBeNull()
      await setInput(inputByLabel(wrapper.element, 'New password'), 'newpassword1')
      await setInput(inputByLabel(wrapper.element, 'Confirm new password'), 'newpassword1')
      await clickButton(wrapper.element, 'Save password')

      expect(passwordPatch.calls).toHaveLength(0)
      expect(pageText()).toContain('Email is required to set a password')

      await setInput(inputByLabel(wrapper.element, 'Email'), 'oauth@example.com')
      await clickButton(wrapper.element, 'Save password')
      expect(passwordPatch.calls.map(c => c.body)).toEqual([
        { currentPassword: '', newPassword: 'newpassword1', email: 'oauth@example.com', totpCode: '' },
      ])
    })
  })

  describe('account deletion', () => {
    it('is disabled until a password is set', async () => {
      const wrapper = await mountProfile({ hasPassword: false })

      expect(buttonByText(wrapper.element, 'Delete account').disabled).toBe(true)
      expect(wrapper.text()).toContain('Set a password first to delete your account.')
    })

    it('requires the password in the confirmation dialog', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Delete account')
      await clickButton(document.body, 'Delete my account')

      expect(accountDelete.calls).toHaveLength(0)
      expect(pageText()).toContain('Password is required')
    })

    it('deletes the account, clears the session and goes to the login page', async () => {
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Delete account')
      await setInput(inputByLabel(document.body, 'Password'), 'oldpassword')
      await clickButton(document.body, 'Delete my account')

      expect(accountDelete.calls.map(c => c.body)).toEqual([{ password: 'oldpassword', totpCode: '' }])
      await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('/login'))
      expect(sessionDelete.calls).toHaveLength(1)
    })

    it('asks for an authenticator code when 2FA is enabled', async () => {
      const wrapper = await mountProfile({ totpEnabled: true })
      await clickButton(wrapper.element, 'Delete account')
      await setInput(inputByLabel(document.body, 'Password'), 'oldpassword')
      await clickButton(document.body, 'Delete my account')

      expect(accountDelete.calls).toHaveLength(0)
      expect(pageText()).toContain('Authenticator code is required')
    })

    it('keeps the user logged in and shows the server message when deletion fails', async () => {
      accountDelete.fail(403, 'Wrong password')
      const wrapper = await mountProfile()
      await clickButton(wrapper.element, 'Delete account')
      await setInput(inputByLabel(document.body, 'Password'), 'nope')
      await clickButton(document.body, 'Delete my account')

      await toasted({ title: 'Account deletion failed', description: 'Wrong password' })
      expect(sessionDelete.calls).toHaveLength(0)
      expect(navigateToMock).not.toHaveBeenCalled()
    })
  })

  describe('login providers', () => {
    async function clickUnlinkGitHub(wrapper: Awaited<ReturnType<typeof mountProfile>>) {
      const button = Array.from(wrapper.element.querySelectorAll('button')).find(
        candidate => candidate.textContent?.includes('Unlink') && candidate.textContent.includes('GitHub'),
      )
      expect(button, 'button "Unlink GitHub" not found').toBeTruthy()
      button!.click()
      await flushPromises()
    }

    it('offers to link GitHub when it is not linked', async () => {
      const wrapper = await mountProfile({}, [])

      const link = Array.from(wrapper.element.querySelectorAll('a')).find(a => a.textContent?.includes('Link GitHub'))
      expect(link?.getAttribute('href')).toBe('/api/auth/oauth/login?provider=github&intent=link')
      expect(queryButton(wrapper.element, 'Unlink')).toBeNull()
    })

    it('unlinks GitHub and reports it', async () => {
      const wrapper = await mountProfile({}, ['github'])
      await clickUnlinkGitHub(wrapper)

      expect(unlinkPost.calls.map(c => c.body)).toEqual([{ provider: 'github' }])
      await toasted({ title: 'GitHub unlinked' })
    })

    it('shows the server message when unlinking fails', async () => {
      unlinkPost.fail(409, 'Cannot unlink the only login method')
      const wrapper = await mountProfile({}, ['github'])
      await clickUnlinkGitHub(wrapper)

      await toasted({ title: 'Unlink failed', description: 'Cannot unlink the only login method' })
    })

    it('reports the result of the OAuth link redirect', async () => {
      await mountInApp(profile, { route: '/profile?oauth=link_conflict&provider=github' })
      await flushPromises()

      await toasted({ title: 'GitHub not linked' })
    })
  })

  describe('profile picture', () => {
    async function pick(wrapper: Awaited<ReturnType<typeof mountProfile>>, file: File | null) {
      await clickButton(wrapper.element, 'Edit profile')
      const input = wrapper.element.querySelector('input[type="file"]') as HTMLInputElement
      Object.defineProperty(input, 'files', { value: file ? [file] : [], configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await flushPromises()
    }

    it('uploads the chosen picture', async () => {
      const wrapper = await mountProfile()
      await pick(wrapper, new File(['x'], 'me.png', { type: 'image/png' }))

      expect(avatarPost.calls).toHaveLength(1)
      await toasted({ title: 'Profile picture updated' })
    })

    it('does nothing when no file was chosen', async () => {
      const wrapper = await mountProfile()
      await pick(wrapper, null)

      expect(avatarPost.calls).toHaveLength(0)
      expect(toastAdd).not.toHaveBeenCalled()
    })

    it('shows the server message when the upload fails', async () => {
      avatarPost.fail(413, 'Image is too large')
      const wrapper = await mountProfile()
      await pick(wrapper, new File(['x'], 'me.png', { type: 'image/png' }))

      await toasted({ title: 'Upload failed', description: 'Image is too large' })
    })
  })
})
