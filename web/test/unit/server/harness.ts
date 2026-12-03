import { vi } from 'vitest'
import { checkPendingTotp, getPendingTotpUserId, startPendingTotp } from '../../../server/utils/pendingTotp'

// Test doubles for the Nitro/h3 auto-imported globals that web/server code uses, so the
// route handlers can be unit tested without starting a server.

export interface FakeUser {
  id: string
  name: string
  email: string | null
  role?: string
}

export interface FakeEventInit {
  user?: FakeUser | null
  secure?: Record<string, unknown>
  params?: Record<string, string>
  query?: Record<string, unknown>
  body?: unknown
  headers?: Record<string, string>
  cookies?: Record<string, string>
  multipart?: Array<{ name?: string; data?: Buffer; type?: string; filename?: string }>
}

export interface FakeEvent extends FakeEventInit {
  status?: number
  responseHeaders: Record<string, string>
  setCookies: Array<{ name: string; value: string; options: Record<string, unknown> }>
  deletedCookies: Array<{ name: string; options: Record<string, unknown> }>
}

export function makeEvent(init: FakeEventInit = {}): FakeEvent {
  return { responseHeaders: {}, setCookies: [], deletedCookies: [], ...init }
}

export const asUser = (overrides: Partial<FakeUser> = {}): FakeUser =>
  ({ id: '7', name: 'alice', email: 'alice@example.com', role: 'user', ...overrides })

export const mocks = {
  callUserService: vi.fn(),
  fetchUserServiceFile: vi.fn(),
  setUserSession: vi.fn(),
  replaceUserSession: vi.fn(),
  clearUserSession: vi.fn(),
  runtimeConfig: {} as Record<string, unknown>,
}

// Errors thrown by createError, as plain objects the tests can match on.
export class HttpError extends Error {
  constructor(public statusCode: number, public statusMessage: string) {
    super(statusMessage)
  }
}

export function installNitroGlobals() {
  const globals: Record<string, unknown> = {
    defineEventHandler: (handler: unknown) => handler,
    createError: ({ statusCode, statusMessage }: { statusCode: number; statusMessage: string }) =>
      new HttpError(statusCode, statusMessage),
    requireUserSession: async (event: FakeEvent) => {
      if (!event.user) throw new HttpError(401, 'Unauthorized')
      return { user: event.user, secure: event.secure }
    },
    getUserSession: async (event: FakeEvent) => ({ user: event.user ?? undefined, secure: event.secure }),
    setUserSession: mocks.setUserSession,
    replaceUserSession: mocks.replaceUserSession,
    clearUserSession: mocks.clearUserSession,
    readBody: async (event: FakeEvent) => event.body,
    readMultipartFormData: async (event: FakeEvent) => event.multipart,
    getRouterParam: (event: FakeEvent, name: string) => event.params?.[name],
    getQuery: (event: FakeEvent) => event.query ?? {},
    getHeader: (event: FakeEvent, name: string) => event.headers?.[name.toLowerCase()],
    getCookie: (event: FakeEvent, name: string) => event.cookies?.[name],
    setCookie: (event: FakeEvent, name: string, value: string, options: Record<string, unknown>) => {
      event.setCookies.push({ name, value, options })
    },
    deleteCookie: (event: FakeEvent, name: string, options: Record<string, unknown>) => {
      event.deletedCookies.push({ name, options })
    },
    setResponseStatus: (event: FakeEvent, status: number) => { event.status = status },
    setResponseHeader: (event: FakeEvent, name: string, value: string) => { event.responseHeaders[name] = value },
    sendRedirect: (_event: FakeEvent, location: string, status: number) => ({ redirect: location, status }),
    useRuntimeConfig: () => mocks.runtimeConfig,
    callUserService: mocks.callUserService,
    fetchUserServiceFile: mocks.fetchUserServiceFile,
    // The real helpers: they only use the session globals stubbed above
    startPendingTotp,
    getPendingTotpUserId,
    checkPendingTotp,
    getRequestIP: (event: FakeEvent) => event.headers?.['x-test-ip'],
  }
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
}

export function resetMocks() {
  Object.values(mocks).forEach(m => typeof m === 'function' && (m as ReturnType<typeof vi.fn>).mockReset())
  mocks.runtimeConfig = {}
}

type Handler = (event: FakeEvent) => Promise<unknown>
const routeModules = import.meta.glob('../../../server/api/**/*.ts')

// Loads a route handler by its path below web/server/api, e.g. 'friends/add.post.ts'.
export async function loadRoute(path: string): Promise<Handler> {
  const loader = routeModules[`../../../server/api/${path}`]
  if (!loader) throw new Error(`Unknown route ${path}`)
  return ((await loader()) as { default: Handler }).default
}

// The arguments of the last callUserService call.
export function lastServiceCall() {
  const calls = mocks.callUserService.mock.calls
  const [path, options] = calls[calls.length - 1] ?? []
  return { path: path as string, options: (options ?? {}) as { method?: string; body?: unknown; userId?: unknown } }
}
