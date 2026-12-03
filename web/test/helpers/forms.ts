import { expect } from 'vitest'
import type { VueWrapper } from '@vue/test-utils'
import { flushPromises } from '@vue/test-utils'

type Wrapper = Pick<VueWrapper, 'get' | 'getComponent' | 'findAllComponents'>

// Selects an input by the placeholder the page renders for it.
export const byPlaceholder = (placeholder: string) => `input[placeholder="${placeholder}"]`

// Submits a UForm inside the wrapper and waits for validation and handlers to settle.
export async function submitForm(wrapper: Wrapper, index = 0) {
  const form = wrapper.findAllComponents({ name: 'UForm' })[index]
  expect(form, `UForm #${index} not found`).toBeTruthy()
  await (form!.vm as unknown as { submit: () => Promise<void> }).submit()
  await flushPromises()
}

// Checks that a field is marked invalid and linked to a visible error message.
export function expectAccessibleError(wrapper: Wrapper, selector: string, message: string) {
  const input = wrapper.get(selector)
  expect(input.attributes('aria-invalid')).toBe('true')

  const errorId = input.attributes('aria-describedby')
  expect(errorId).toBeTruthy()
  expect(wrapper.get(`#${errorId}`).text()).toContain(message)
}

// Checks that a field is marked invalid and has some error message, whatever its wording.
export function expectInvalid(wrapper: Wrapper, selector: string) {
  const input = wrapper.get(selector)
  expect(input.attributes('aria-invalid')).toBe('true')
  const errorId = input.attributes('aria-describedby')
  expect(errorId).toBeTruthy()
  expect(wrapper.get(`#${errorId}`).text().length).toBeGreaterThan(0)
}

// Checks that a field has no validation error.
export function expectNoError(wrapper: Wrapper, selector: string) {
  expect(wrapper.get(selector).attributes('aria-invalid')).not.toBe('true')
}

type Root = ParentNode

// Finds an input through its visible label text. Pass `document.body` for teleported content (modals).
export function inputByLabel(root: Root, labelText: string): HTMLInputElement {
  const label = Array.from(root.querySelectorAll('label')).find(l => l.textContent?.trim().startsWith(labelText))
  expect(label, `label "${labelText}" not found`).toBeTruthy()
  const input = root.querySelector(`[id="${label!.htmlFor}"]`)
  expect(input, `input for label "${labelText}" not found`).toBeTruthy()
  return input as HTMLInputElement
}

export function queryInputByLabel(root: Root, labelText: string): HTMLInputElement | null {
  const label = Array.from(root.querySelectorAll('label')).find(l => l.textContent?.trim().startsWith(labelText))
  return label ? root.querySelector<HTMLInputElement>(`[id="${label.htmlFor}"]`) : null
}

export async function setInput(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

// Finds a button by its text. Matches exactly after trimming.
export function queryButton(root: Root, text: string): HTMLButtonElement | null {
  return (Array.from(root.querySelectorAll('button')).find(b => b.textContent?.trim() === text) as HTMLButtonElement | undefined) ?? null
}

export function buttonByText(root: Root, text: string): HTMLButtonElement {
  const button = queryButton(root, text)
  expect(button, `button "${text}" not found`).toBeTruthy()
  return button!
}

export async function clickButton(root: Root, text: string) {
  buttonByText(root, text).click()
  await flushPromises()
}

// Finds the list or table row that shows the given text, e.g. a user name.
export function rowWithText(root: Root, text: string): HTMLElement {
  const row = Array.from(root.querySelectorAll<HTMLElement>('li, tr')).find(r => r.textContent?.includes(text))
  expect(row, `row containing "${text}" not found`).toBeTruthy()
  return row as HTMLElement
}

// Clicks a button inside a row; a text of `null` matches buttons that have no text (icon buttons) by index.
export async function clickRowButton(root: Root, rowText: string, button: string | number) {
  const row = rowWithText(root, rowText)
  const target = typeof button === 'number'
    ? row.querySelectorAll('button')[button]
    : queryButton(row, button)
  expect(target, `button ${button} in row "${rowText}" not found`).toBeTruthy()
  ;(target as HTMLButtonElement).click()
  await flushPromises()
}
