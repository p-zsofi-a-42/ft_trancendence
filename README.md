*This project has been created as part of the 42 curriculum by eadlim, ejakob, zpalotas, cgeringe.*

# SimConomy

## Description

**SimConomy** is a multiplayer, real-time business simulation game for the browser. Each player runs a software
startup. Every round (a "quarter") all players secretly decide how many developers and salespeople to hire, which
price to charge and how much to spend on marketing. When the round timer ends, a market model resolves everyone's
decisions at once: companies compete for the same pool of customers, and the player whose company ends with the best
numbers wins. Around the game there is a full social platform: accounts, friends, chat, profiles and an admin
panel.

**Goal:** a complete, secure, multi-user web application that works for many users at the same time, built as a set of
small services behind one HTTPS entry point and started with a single command.

### Key features

- Create a game "foyer" with 1–5 players, invite friends by code or directly from chat, configure rounds, round
  length and starting capital.
- Live game: round timer, decision forms (developers, sales, price, marketing), finance / sales / development /
  statistics views, pause and resume, results page with per-round charts.
- Accounts with e-mail/username and password, GitHub OAuth 2.0 and optional two-factor authentication (TOTP with
  recovery codes).
- Friends, friend requests, blocking, online status, direct chat with unread badges, profiles with avatars.
- Admin area to search, edit, promote and delete users.
- HTTPS everywhere through a Caddy reverse proxy; secrets handled as Docker secrets.

## Instructions

### Prerequisites

| Tool | Notes |
|---|---|
| Docker and Docker Compose v2 | Everything (web, services, databases, Redis, proxy) runs in containers |
| `make`, `bash` | Wrapper commands and the setup script |
| Google Chrome (latest stable) | Target browser. Port 80 and 443 must be free, or set `HTTP_PORT` / `HTTPS_PORT` |
| A GitHub OAuth app (optional) | Only needed for "Sign in with GitHub". Callback: `https://localhost/api/auth/oauth/callback` |

Node.js is **not** needed on the host; Node 24 runs inside the containers.

### Configuration (`.env`)

Credentials live in a local `.env` that is ignored by Git. [`.env.example`](.env.example) lists every variable.

```bash
./setup.sh
```

`setup.sh` asks for the database and admin credentials (empty input reuses the defaults in `secrets/`), generates the
random token secrets, writes `.env` and `web/.env`, builds the development images, initialises the databases and
creates the `.setup-complete` flag. To set it up by hand, copy `.env.example` to `.env` (and `web/.env.example` to
`web/.env`) and fill in all values. After the script, open `.env` and check that no `your_…_here` placeholder is left
(for example the `GAME_DB_*` values). Notes:

- `NUXT_OAUTH_GITHUB_CLIENT_ID` / `NUXT_OAUTH_GITHUB_CLIENT_SECRET` come from your GitHub OAuth app. Generate
  `NUXT_OAUTH_TOKEN_KEY` with `openssl rand -base64 32`.
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` define the first admin account (created when the user database is
  first initialised). Leave `ADMIN_PASSWORD` empty to skip it.
- Passwords and keys reach the containers as Docker secrets, not environment variables. See [setup.md](setup.md).

### Run

```bash
make prod      # production build, https://localhost
make dev       # development build with hot reload, https://localhost
```

Open <https://localhost>. Caddy signs its certificate with a local CA, so Chrome shows a warning until you trust it:

```bash
make trust-cert    # exports and imports Caddy's root CA into Chrome, then restart Chrome (chrome://quit)
```

Only ports 80 (redirects to HTTPS) and 443 are published. All other services are reachable only inside the Docker
networks.

### Useful commands

| Command | Purpose |
|---|---|
| `make help` | List all targets |
| `make logs` | Follow the development logs |
| `make stop` / `make down` | Stop / remove the development containers |
| `make rebuild` / `make rebuild-prod` | Rebuild after Dockerfile or image changes (keeps data) |
| `make clean-rebuild` | Rebuild with fresh Node dependency volumes |
| `make reset-all-data` | **Deletes** databases and avatars, then re-initialises them |
| `make test` | Web unit and component tests (in a container) |
| `make test-user-service` | User service integration tests on a throwaway stack |

More on rebuilds, cleanup and database initialisation: [setup.md](setup.md). Test layers and how to write tests:
[web/test/test.md](web/test/test.md). Smoke tests with `curl` live in [tests/](tests).

## Team Information

| Member (42 login) | Role(s) | Responsibilities |
|---|---|---|
| **ejakob** | Product Owner, Developer | Product vision and game design, prioritises features and validates finished work, owns the game service and its database |
| **eadlim** | Project Manager, Developer | Organises meetings and planning, tracks progress and blockers, builds the game and foyer frontend and the design system |
| **cgeringe** | Technical Lead / Architect, Developer | Architecture and stack decisions, security, reviews critical changes, owns the web BFF, user service, authentication, social features and documentation |
| **zpalotas** | Developer | Docker/Compose tooling, Makefile and CI, automated tests, theme and UI polish |

## Project Management

- **Organisation:** work was split by feature into short-lived branches (`feat/…`, `fix/…`, `add/…`) that are merged
  into `development` through reviewed pull requests; `main` holds stable states. A pull request template and a CI
  workflow (compose validation, image builds, web tests) guard every merge.
- **Task tracking:** GitHub Issues and Pull Requests, plus Notion for the backlog and notes.
- **Communication:** Discord for daily coordination; regular team meetings to sync on progress and blockers.
- **Documentation:** design notes for the larger features are kept in [doc/](doc).

## Technical Stack

| Layer | Technology |
|---|---|
| Frontend | [Nuxt 4](https://nuxt.com) (Vue 3, TypeScript), [Nuxt UI 4](https://ui.nuxt.com) and [Tailwind CSS 4](https://tailwindcss.com), `nuxt-charts`, light/dark theme |
| Backend for frontend (BFF) | Nuxt's Nitro server: session cookies (`nuxt-auth-utils`), input validation with [zod](https://zod.dev), WebSocket routes, signed calls to the services |
| User service | [Nitro](https://nitro.build) (TypeScript), [Drizzle ORM](https://orm.drizzle.team), scrypt password hashing, `otpauth` for TOTP, Redis rate limiting |
| Game service | Nitro v3 (TypeScript), Drizzle ORM, `mathjs`, a round scheduler plugin |
| Databases | PostgreSQL 16, one database per service (`user-db`, `game-db`) |
| Cache / messaging | Redis 7 (presence, rate limits, pub/sub for chat and game events; nothing persisted) |
| Edge | Caddy 2 (HTTPS with an internal CA, HSTS, WebSocket proxying) |
| Tooling | Docker Compose, Makefile, GitHub Actions, Vitest, `@nuxt/test-utils` |

```text
Browser ──HTTPS──► Caddy ──► web (Nuxt: UI + BFF + WebSockets)
                                │            │
                        signed JWT      signed JWT
                                ▼            ▼
                         user service    game service
                           │      │         │      │
                       user-db   Redis    game-db  Redis
```

### Justification of the major choices

- **Nuxt for frontend and BFF:** one framework for pages and the server API. The browser never talks to the
  internal services; the BFF holds the session and forwards calls with a 60 second signed service token, so each
  service can trust who the user is without sharing cookies.
- **Microservices (user / game):** accounts and social features are independent from the game logic, can be
  developed in parallel by different people, and each has its own database and network. A service only receives its
  own token secret and database credentials.
- **PostgreSQL:** relational data with strict constraints (unique pairs, check constraints, cascading deletes) fits
  users, friendships, chats and games. **Redis** is used where data is short-lived: online presence, rate limits and
  fan-out of WebSocket messages.
- **Drizzle ORM:** typed schema and queries in TypeScript without a heavy runtime.
- **Caddy:** automatic local HTTPS in one small config file, required because all browser-facing traffic must use
  HTTPS.
- **Security by default:** hashed and salted passwords, rate limiting and lockouts on login and TOTP, encrypted
  stored OAuth tokens, Docker secrets, `no-new-privileges` and dropped capabilities on containers, separate
  internal networks.

## Database Schema

Two separate PostgreSQL databases. SQL sources: [db/schema.sql](db/schema.sql) (users) and [db/game/](db/game) (game).
Both are initialised automatically on first start.

### User database

```mermaid
erDiagram
    users ||--o{ oauth : "has"
    providers ||--o{ oauth : "issues"
    users ||--o{ totp_recovery_codes : "has"
    users ||--o{ friendships : "requester / addressee"
    users ||--o{ blocks : "blocker / blocked"
    users ||--o{ conversations : "user_a / user_b"
    conversations ||--o{ messages : "contains"
    users ||--o{ messages : "sends"
    conversations ||--o{ conversation_reads : "tracks"
    users ||--o{ conversation_reads : "reads"
    users ||--o{ social_events : "notified by"
```

| Table | Key fields | Notes |
|---|---|---|
| `users` | `id`, `name` (unique), `email` (unique, nullable), `password_hash` (nullable), `role` (`user`/`admin`), `totp_secret`, `totp_enabled`, `avatar_file`, `created_at` | OAuth-only accounts have no password; a password account must have an e-mail; e-mails are unique case-insensitively |
| `providers` | `id`, `name` | OAuth providers (GitHub) |
| `oauth` | `user_id` → users, `provider_id` → providers, `provider_user_id`, `access_token_enc`, `refresh_token_enc`, `access_token_expires_at` | Provider tokens are encrypted by the app; one link per user and provider |
| `totp_recovery_codes` | `user_id` → users, `code_hash`, `used_at` | Single-use, stored hashed |
| `friendships` | `requester_id`, `addressee_id` → users, `status` (`pending`/`accepted`) | One row per pair regardless of direction (unique index on `LEAST/GREATEST`) |
| `blocks` | `blocker_id`, `blocked_id` → users (composite PK) | |
| `conversations` | `user_a_id` < `user_b_id` → users | One direct conversation per pair |
| `messages` | `conversation_id`, `sender_id`, `body` (1–2000 chars), `client_id` (UUID), `created_at` | `client_id` makes sending idempotent |
| `conversation_reads` | `conversation_id`, `user_id`, `last_read_message_id` | Basis for unread counts |
| `social_events` | `user_id`, `kind` (`accepted`/`incoming`), `seen_at` | Friend-activity badge on the Social page |

### Game database

```mermaid
erDiagram
    games ||--o{ companies : "has"
    games ||--o{ rounds : "has"
    rounds ||--o{ round_results : "produces"
    companies ||--o{ round_results : "owns"
    games ||--o{ round_results : "has"
```

| Table | Key fields | Notes |
|---|---|---|
| `games` | `id`, `id_code` (unique invite code), `n_players` (1–5), `n_rounds`, `current_round`, `seed_capital`, `minutes_per_round` (1–60), `creator_id`, `status` (`created`/`ongoing`/`done`) | `creator_id` references a user in the user database (no cross-database foreign key) |
| `companies` | `game_id` → games, `user_id`, `name`, `color` (`#RRGGBB`) | One company per user per game |
| `rounds` | `game_id` → games, `index`, `ends_at`, `paused_at`, `status` (`ongoing`/`paused`/`done`) | Partial index finds due rounds for the scheduler |
| `round_results` | `round_id`, `company_id`, `capital`, `customers`, `quality`, `n_developers`, `n_salespeople`, `n_support`, `hire_dev`, `hire_sal`, `price`, `marketing`, `ownership`, `locked` | One row per company and round; holds both the decisions and the computed outcome |

## Features List

Contributors are derived from the Git history (see [Individual Contributions](#individual-contributions)).

| Feature | Description | Main contributor(s) |
|---|---|---|
| Registration and login | E-mail/username and password, validated in frontend (zod) and backend, scrypt hashes, rate limiting | cgeringe, zpalotas |
| GitHub OAuth 2.0 | State + PKCE, encrypted token storage, link/unlink from the profile, auto-created accounts ([doc/OAuth.md](doc/OAuth.md)) | cgeringe |
| Two-factor authentication | TOTP with QR setup, recovery codes, re-authentication for changes ([doc/TwoFactorAuth.md](doc/TwoFactorAuth.md)) | cgeringe, zpalotas |
| Profile | Edit name/e-mail, change or set password, upload avatar (default avatar, 2 MB limit), delete own account, public profile pages | cgeringe, eadlim |
| Friends and blocking | Requests, accept/decline, remove, block/unblock, activity badges | cgeringe |
| Online presence | Green dot for online friends, WebSocket + Redis ([doc/ws-presence.md](doc/ws-presence.md)) | cgeringe |
| Chat | Direct messages between friends over WebSockets, history, unread counts, game invitations, profile shortcut ([doc/ws-chat.md](doc/ws-chat.md)) | cgeringe, ejakob |
| Admin panel | Search, filter, edit role, delete users, protections against removing the last admin ([doc/AdminPermission.md](doc/AdminPermission.md)) | cgeringe |
| Game foyer | Create a game, settings, invite link/code, live player list, company name and colour | ejakob, eadlim |
| Game | Round timer, decision inputs, finance/sales/development/statistics views, pause/resume, scheduler closes rounds and computes results | ejakob, eadlim |
| Results | Per-round charts for capital, customers and more, stored round history | ejakob, cgeringe, eadlim |
| Home page, theme, layout | Landing page, responsive layout, custom light/dark theme and reusable components | eadlim, zpalotas, cgeringe |
| Infrastructure | Docker Compose, Docker secrets, Caddy HTTPS, Makefile, CI, setup script | zpalotas, cgeringe |
| Tests | Component, BFF unit, user service integration and smoke tests | cgeringe, zpalotas |

## Modules

**Target:** 14 points. **Claimed:** 22 points (bonus is capped at 5 extra points).

| # | Module | Type | Points |
|---|---|---|---|
| 1 | Use a framework for frontend and backend (Nuxt + Nitro) | Major | 2 |
| 2 | Real-time features with WebSockets | Major | 2 |
| 3 | User interaction (chat, profiles, friends) | Major | 2 |
| 4 | Standard user management and authentication | Major | 2 |
| 5 | Advanced permissions system | Major | 2 |
| 6 | Backend as microservices | Major | 2 |
| 7 | Web-based game (SimConomy) | Major | 2 |
| 8 | Multiplayer game (more than two players) | Major | 2 |
| 9 | Use an ORM for the database (Drizzle) | Minor | 1 |
| 10 | Remote authentication with OAuth 2.0 (GitHub) | Minor | 1 |
| 11 | Two-factor authentication (TOTP) | Minor | 1 |
| 12 | Game statistics and match history | Minor | 1 |
| 13 | Advanced chat features | Minor | 1 |
| 14 | Game customization options | Minor | 1 |
| | **Total** | 8 Major + 6 Minor | **22** |

### Justification and implementation

1. **Frameworks (Major):** Nuxt (Vue) provides pages and the BFF; Nitro powers the two backend services. Chosen
   so the whole team works in one language and one set of conventions. *cgeringe, eadlim, ejakob.*
2. **Real-time (Major):** three WebSocket endpoints (`/ws/presence`, `/ws/chat`, `/ws/game`) in the BFF. Browsers get
   a 15 second one-time ticket (JWT) from an authenticated route, then connect; messages are fanned out through Redis
   pub/sub so they reach all open tabs, with automatic subscribe/unsubscribe and periodic snapshots to recover from
   missed events. *cgeringe, ejakob.*
3. **User interaction (Major):** friends system, direct chat between friends, public profile pages, blocking.
   *cgeringe.*
4. **Standard user management (Major):** profile editing, avatar upload with default avatar, friends with online
   status, profile pages, account deletion. *cgeringe, eadlim.*
5. **Advanced permissions (Major):** `role` on users, an admin guard checked against the database on every request
   (demotions apply immediately), admin CRUD with filters and pagination, admin-only page, safeguards for the last
   admin and self-deletion. *cgeringe.*
6. **Microservices (Major):** `web` (BFF), `user` and `game` are separate containers with one responsibility each,
   communicating over REST with short-lived signed tokens, separate databases and isolated Docker networks.
   *cgeringe, ejakob, zpalotas.*
7. **Web-based game (Major):** a live multi-player business simulation with clear rules (decisions per round, a
   market model decides customers and capital) and a win condition (company valuation after the last round).
   *ejakob, eadlim.*
8. **Multiplayer 3+ (Major):** a game supports up to 5 players that all decide simultaneously; the market model
   compares each company to all competitors, the server closes the round for everybody at once and results are pushed
   to every client over WebSockets. *ejakob, eadlim.*
9. **ORM (Minor):** Drizzle ORM with typed schemas in both services. *cgeringe, ejakob.*
10. **OAuth (Minor):** GitHub login with state and PKCE; works together with 2FA. *cgeringe.*
11. **2FA (Minor):** TOTP (RFC 6238) with locally generated QR codes, hashed recovery codes and rate limiting.
    *cgeringe, zpalotas.*
12. **Game statistics and match history (Minor):** per-round history of every company is stored and shown as
    selectable charts on the results page. *ejakob, cgeringe, eadlim.*
13. **Advanced chat (Minor):** block users, game invitations from chat, access to profiles from chat, persistent
    history. *cgeringe, ejakob.*
14. **Game customization (Minor):** the host configures number of players, number of rounds, minutes per round and
    starting capital (with defaults), and each player chooses a company name and colour. *ejakob, eadlim.*

> Modules are only worth points if they work during the evaluation. The team should re-check items 12 and 13
> against the subject's bullet lists (see [Known limitations](#known-limitations)).

## Individual Contributions

*Drafted from the Git history and the code layout; each member should review and complete their own section.*

### ejakob (Product Owner)
- Game concept and rules; game service (create/update games, companies, rounds, results), scheduler that closes
  rounds, market model ([services/game/core](services/game/core)); game database schemas.
- Foyer and game WebSocket integration, game invitations, round pause/resume.
- *Challenges:* resolving rounds exactly once for all players, and recovering rounds that expired while the service
  was down (the scheduler pauses overdue rounds on start).

### eadlim (Project Manager)
- Project coordination and planning.
- Game frontend: foyer (settings, players, invite, company configuration), game page with tabs (overview, finance,
  sales, development, statistics), custom sidebar, form components with validation tooltips.
- Theme and design system pieces used across the app.
- *Challenges:* a layout that works from small to large screens with many data-heavy views.

### cgeringe (Tech Lead)
- Architecture of the BFF + microservice design, signed service tokens, WebSocket tickets, Docker secrets and
  network isolation, Caddy HTTPS.
- User service: registration, login, password handling, profile, avatar, account deletion, friends, blocks, chat,
  presence, admin API, OAuth (GitHub, PKCE), 2FA, rate limiting.
- Web BFF routes and frontend pages for login, register, profile, social, chats, admin.
- Documentation in [doc/](doc), user service and web test suites, security reviews.
- *Challenges:* keeping presence and chat consistent across several tabs and friend changes (solved with Redis
  pub/sub, a Lua script for atomic online/offline transitions and periodic snapshots); keeping credentials out of
  `docker inspect` (Docker secrets plus an entrypoint).

### zpalotas (Developer)
- Compose structure, Makefile targets for development, production, cleanup and rebuilds, setup script, CI workflow.
- First automated tests and test containers; custom colour theme (light/dark), fonts, icons, toasts and form
  messages.
- *Challenges:* reproducible environments on school computers (dev/prod profiles that do not clash, no stale
  anonymous volumes).

## Known limitations

These are honest gaps found while writing this README and should be resolved before the evaluation:

- **Privacy Policy and Terms of Service pages** are mandatory by the subject, but are not implemented yet. Add the
  pages and link them from the footer.
- **Advanced chat:** typing indicators, read receipts and game/tournament notifications in chat are not
  implemented (blocking, invitations, profile access and persistent history are).
- **Game statistics:** round history, charts, a live leaderboard and a derived news feed exist; achievements do not.
- **OAuth:** token refresh/revocation handling and error pages for the OAuth routes are still open (see the OAuth
  notes in [doc/OAuth.md](doc/OAuth.md)); only GitHub is configured as a provider.
- **Results page:** the formula-based chart is a placeholder.
- The game is not covered by automated tests yet.

## Resources

### References

- [Nuxt documentation](https://nuxt.com/docs) and [Nuxt UI](https://ui.nuxt.com/docs)
- [Nitro](https://nitro.build) and [H3](https://h3.dev)
- [Vue 3](https://vuejs.org/guide/introduction.html), [Tailwind CSS](https://tailwindcss.com/docs)
- [nuxt-auth-utils](https://github.com/atinux/nuxt-auth-utils)
- [Drizzle ORM](https://orm.drizzle.team/docs/overview) and [PostgreSQL 16 docs](https://www.postgresql.org/docs/16/)
- [Redis pub/sub](https://redis.io/docs/latest/develop/interact/pubsub/) and [Lua scripting](https://redis.io/docs/latest/develop/interact/programmability/eval-intro/)
- [Caddy](https://caddyserver.com/docs/) (`tls internal`, `reverse_proxy`)
- [Docker Compose](https://docs.docker.com/compose/) and [Docker secrets](https://docs.docker.com/compose/how-tos/use-secrets/)
- [RFC 6749 (OAuth 2.0)](https://www.rfc-editor.org/rfc/rfc6749), [RFC 7636 (PKCE)](https://www.rfc-editor.org/rfc/rfc7636),
  [RFC 6238 (TOTP)](https://www.rfc-editor.org/rfc/rfc6238), [GitHub OAuth apps](https://docs.github.com/en/apps/oauth-apps)
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/) (authentication, password storage, session management)
- [Vitest](https://vitest.dev) and [Nuxt test utils](https://nuxt.com/docs/getting-started/testing)

### Use of AI

AI assistants were used for:

- **Code assistance:** suggestions and refactoring help while writing the frontend, BFF routes and services.
- **Test writing:** drafting component, unit and integration tests, which were then run and adjusted by the authors.
- **Documentation drafts:** first versions of the files in [doc/](doc), [setup.md](setup.md) and this README.

All AI output was reviewed, tested and understood by the team before being merged; the architecture, security
design and game design are the team's own decisions.
