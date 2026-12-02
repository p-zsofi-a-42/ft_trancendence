import { vi } from 'vitest'

// Minimal stand-in for the browser WebSocket that tests can drive.
export class MockWebSocket {
  static instances: MockWebSocket[] = []
  static readonly OPEN = 1

  readyState = MockWebSocket.OPEN
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  sent: string[] = []
  close = vi.fn(() => { this.onclose?.() })

  constructor(public url: string) {
    MockWebSocket.instances.push(this)
  }

  send(data: string) {
    this.sent.push(data)
  }

  // Simulates the connection being established.
  open() {
    this.onopen?.()
  }

  // Simulates the server pushing a JSON message.
  receive(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) })
  }

  // Simulates the connection dropping without the client closing it.
  drop() {
    this.onclose?.()
  }
}

// Replaces the global WebSocket for a test and returns the sockets created so far.
export function stubWebSocket() {
  MockWebSocket.instances = []
  vi.stubGlobal('WebSocket', MockWebSocket)
  return MockWebSocket.instances
}

export function lastSocket() {
  return MockWebSocket.instances[MockWebSocket.instances.length - 1]
}
