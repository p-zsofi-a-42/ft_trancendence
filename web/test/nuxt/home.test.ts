import { beforeEach, describe, expect, it } from 'vitest'
import home from '../../app/pages/index.vue'
import { mountInApp } from '../helpers/mount'

const hrefs = (wrapper: Awaited<ReturnType<typeof mountInApp>>) =>
  wrapper.findAll('a').map(a => a.attributes('href'))

beforeEach(() => {
  useUserSession().session.value = {}
})

describe('Home page', () => {
  it('offers Register and Login to visitors', async () => {
    const wrapper = await mountInApp(home)

    expect(hrefs(wrapper)).toContain('/register')
    expect(hrefs(wrapper)).toContain('/login')
    expect(hrefs(wrapper)).not.toContain('/play')
  })

  it('offers Play now to logged-in users', async () => {
    useUserSession().session.value = { user: { id: '1', name: 'alice' } }
    const wrapper = await mountInApp(home)

    expect(hrefs(wrapper)).toContain('/play')
    expect(hrefs(wrapper)).not.toContain('/register')
    expect(hrefs(wrapper)).not.toContain('/login')
  })
})
