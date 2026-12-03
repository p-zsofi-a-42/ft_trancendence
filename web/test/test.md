# This folder contains unit, Nuxt component and end-to-end tests

To run the unit and Nuxt tests:
```bash
make test
```

On a machine without Node 24 (for example a school computer), run the same suite in a throwaway container:
```bash
web/test/run-in-docker.sh                  # everything
web/test/run-in-docker.sh --project nuxt   # only the component tests
web/test/run-in-docker.sh test/nuxt/chat.test.ts
```

## Layers

| Layer | Where | What it tests | Run with |
|---|---|---|---|
| Component tests | `test/nuxt/` | Pages and components in a real Nuxt app: login, register, profile, 2FA, friends and requests, blocks, chat, presence, admin users | `make test` |
| BFF unit tests | `test/unit/server/` | The `web/server` routes and utils with mocked Nitro globals: session handling, what is forwarded to the user service, tokens, OAuth, access control | `make test` |
| User service tests | `services/user/test/` | The user service over HTTP against its own database and Redis | `make test-user-service` |
| Smoke tests | `tests/*/` | The whole stack through the web BFF with `curl` | see below |

Foyer and game are not covered yet.

### Writing component tests

* The helpers are in `test/helpers/`. `mockEndpoint(path, method)` (`endpoints.ts`) mocks an API route, records the
  requests and can answer with data or an error: `api.respond(...)`, `api.fail(409, 'message')`, `api.calls`.
  Errors come as an HTTP status with a JSON `message`, like the real server, because pages read `err.data.message`.
* `mountInApp(page)` (`mount.ts`) mounts inside `UApp`, attached to the document. Tooltips and modals need it,
  and it unmounts automatically after each test. The login and register tests use plain `mountSuspended` because
  `UAuthForm` does not need it.
* Modals and tooltips are teleported to `document.body`, so look there for their content.
* `useToast` and `navigateTo` are mocked per test file with `mockNuxtImport`.
* Handlers run after awaited requests, so wait for the outcome with `vi.waitFor(...)` instead of asserting right
  after a click.
* `MockWebSocket` (`websocket.ts`) replaces the browser WebSocket for chat and presence.

### Writing BFF unit tests

`test/unit/server/harness.ts` installs fakes for the auto-imported Nitro functions (`requireUserSession`,
`readBody`, `setUserSession`, `callUserService`, ...) and loads a route with `loadRoute('friends/add.post.ts')`.

The security rules are covered at every layer: the user service tests check the rate limits, the re-authentication
for 2FA changes, the input rules and the service tokens against a real database and Redis; the BFF unit tests check
the session checks, the membership check before a chat ticket and that no credentials reach a response.

### Known bugs

Tests for behavior that is wrong today use `it.fails(...)` with a comment. They pass while the bug exists and start
failing when it is fixed, which is the reminder to remove `.fails`. There are none at the moment.

## User service tests

```bash
make test-user-service
```

This builds a separate Compose project (`transcendence-user-test`) with its own Postgres and Redis, runs the tests
and removes everything again, also when tests fail. It is safe next to a running stack and never touches its data.
The test helpers refuse to run unless `DATABASE_URL` points at the `user-test-db` service, because they empty the
database and flush Redis (rate limit counters, used TOTP steps) before every test.

## Smoke tests

Each script needs a running stack and talks to the web service (`BASE_URL`, default `http://localhost:3000`).
They create throwaway users and remove them again.

```bash
./tests/social/social_smoke_test.sh   # register, friends, blocks, chats
./tests/totp/totp_smoke_test.sh       # 2FA: setup, login, recovery code, disable (takes about 30 seconds)
ADMIN_USER=<name> ADMIN_PASSWORD=<password> ./tests/admin/admin_smoke_test.sh
```

## End-to-end tests

The e2e test needs to be ran by the user. It may stop and restart the stack, thus it cannot be ran while the productive system should be continuously served. 

Torun:

### 1) auth-session-login
```bash
TEST_AUTH_USERNAME='test-user' TEST_AUTH_PASSWORD='test-password' make test-auth-restart
```

It verifies that the logged-in profile still works after `make down` and
`make dev`. Named volumes are preserved.
