import { readBody, setResponseStatus } from 'h3'
import type { H3Event } from 'h3'
import { registerEndpoint } from '@nuxt/test-utils/runtime'

type Responder = unknown | ((event: H3Event) => unknown)

// Responds like the real server on errors: an HTTP status and a JSON body with `message`,
// which is what the pages read from `err.data.message`. The status text is set for `err.statusMessage`.
export function failWith(event: H3Event, statusCode: number, message: string) {
  setResponseStatus(event, statusCode, message)
  return { statusCode, message }
}

export interface RecordedCall {
  query: Record<string, string>
  body: unknown
}

export interface MockEndpoint {
  // Requests received since the last reset, oldest first.
  calls: RecordedCall[]
  // Sets the response for following requests; a function receives the event.
  respond: (value: Responder) => void
  // Makes following requests fail with an HTTP error carrying `message`.
  fail: (statusCode: number, message: string) => void
  reset: () => void
}

// Registers a mocked API endpoint that records requests and answers with a configurable response.
export function mockEndpoint(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', initial: unknown = {}): MockEndpoint {
  let response: Responder = initial
  const endpoint: MockEndpoint = {
    calls: [],
    respond(value) { response = value },
    fail(statusCode, message) { response = (event: H3Event) => failWith(event, statusCode, message) },
    reset() {
      endpoint.calls = []
      response = initial
    },
  }

  registerEndpoint(path, {
    method,
    handler: async (event) => {
      const body = method === 'GET' ? undefined : await readBody(event).catch(() => undefined)
      const query = Object.fromEntries(new URL(event.node.req.url ?? '/', 'http://localhost').searchParams)
      endpoint.calls.push({ query, body })
      return typeof response === 'function' ? (response as (e: H3Event) => unknown)(event) : response
    },
  })
  return endpoint
}
