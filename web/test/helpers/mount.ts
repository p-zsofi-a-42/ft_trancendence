import { afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { UApp } from '#components'

type Mounted = Awaited<ReturnType<typeof mountSuspended>>
const mounted: Mounted[] = []

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

// Mounts a page inside UApp, like app.vue does, attached to the document so that form submission,
// element ids and teleported content (modals, tooltips) behave as in a browser.
// `options.props` go to the component itself. Mounted pages are unmounted automatically after each test.
export async function mountInApp(component: Component, options: Parameters<typeof mountSuspended>[1] = {}) {
  const { props, ...mountOptions } = options as { props?: Record<string, unknown> } & Record<string, unknown>
  const wrapper = await mountSuspended(
    defineComponent({ render: () => h(UApp, null, { default: () => h(component, props) }) }),
    { attachTo: document.body, ...mountOptions },
  )
  mounted.push(wrapper)
  return wrapper
}
