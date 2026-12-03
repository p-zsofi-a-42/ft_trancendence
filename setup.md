## 1. Create env variables (check .env.example)

`setup.sh` fills in `.env` for you. If you maintain it by hand, note that `USER_TOKEN_SECRET` and `GAME_TOKEN_SECRET` are separate signing secrets (the web service holds both, the user and game services only their own), next to `TOKEN_SECRET` for the WebSocket tickets.

Passwords and keys from `.env` (database, Redis, token secrets, session password, OAuth secret and key, admin password) reach the containers as Docker secrets: files under `/run/secrets`, not environment variables, so they do not show up in `docker inspect`. They are declared at the bottom of `docker-compose.yml`; the Node images turn them into environment variables at start with `docker/secrets-entrypoint.sh`. Connection URLs use `<secret:name>` placeholders for the same reason. To add a secret: declare it under `secrets:`, list it on the service, and pass `NAME_FILE: /run/secrets/<name>` (or use a placeholder in a URL).

## 2. make dev

The site is served over HTTPS at `https://localhost` by the `caddy` service (the only published ports are 80 and 443; 80 redirects to HTTPS). Caddy signs the certificate with its own local CA, so the browser warns until you trust it. To trust it in Chrome/Chromium on Linux, start the stack and run (works for both the `caddy` and the dev `caddy-dev` service):

```bash
make trust-cert
```

This exports the root CA to `caddy-root.crt` and imports it into `~/.pki/nssdb` (it downloads `certutil` temporarily if missing). Then quit Chrome completely (`chrome://quit`) and reopen it. Run it again whenever the `caddy_data` volume is recreated, because Caddy then generates a new CA. For Firefox or other browsers, run `make caddy-cert` and import `caddy-root.crt` manually.

If ports 80/443 are taken or need root, set `HTTP_PORT` / `HTTPS_PORT` in `.env` (for example 8080 / 8443) and open `https://localhost:8443`; update `NUXT_OAUTH_REDIRECT_URI` and the GitHub OAuth app callback to match. Internal traffic between containers stays plain HTTP.

## 3. Database Setup (intialize)
The user database image (`db/user/Dockerfile`) applies `db/schema.sql` and creates the first admin from `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`. This only happens when the `postgres_data` volume is first created. For an existing volume, run `make reset-user-db` (this deletes user data).

Skip admin creation by leaving `ADMIN_PASSWORD` empty. Then the schema is still applied, but no admin account exists.

To apply the schema manually instead (for example on an existing volume):
```bash
docker compose exec -T postgres psql -U your_db_user -d your_db_name < db/schema.sql
```

# Docker rebuild and cleanup rules

## Fast default rebuilds

Use these for normal source, Dockerfile, or container-setting changes:

| Situation | Command | Stops containers | Rebuilds | Deletes application data |
| --- | --- | --- | --- | --- |
| Development rebuild | `make rebuild` | Yes | Yes | No |
| Development rebuild with fresh dependencies | `make clean-rebuild` | Yes | Yes | Node caches only |
| Production rebuild | `make rebuild-prod` | Yes | Yes | No |
| Production rebuild with fresh dependencies | `make clean-rebuild-prod` | Yes | Yes | Node caches only |
| Stop without rebuilding | `make stop` | Yes | No | No |
| Restart containers without rebuilding | `make restart` | No (recreates) | No | No |

Ordinary rebuilds keep `postgres_data`, `game_data`, and `avatars`.

## Separate cleanup commands

- `make clean-cache` removes only the `*_node_modules` named volumes.
- `make clean-runtime` runs `REDIS FLUSHALL` against Redis cache state.
- `make reset-user-db` removes only user/Postgres data, then initializes the schema.
- `make reset-game-db` removes only game data, then initializes the game schema.
- `make reset-avatar` removes only uploaded avatar files.
- `make reset-all-data` removes user and game databases plus avatars.
- `make clean-anonymous-volumes` removes unused anonymous/dangling volumes.

## Explicit full rebuild

`make full-rebuild-dev` is the only compound target that permits data loss:

1. Stops the stack.
2. Removes containers and every Compose named volume.
3. Builds images from scratch.
4. Starts the development stack.
5. Initializes both database schemas.

Do not use it for routine rebuilds or database debugging.

## When the database rejects writes

1. Run `make logs` and inspect PostgreSQL and application errors.
2. Run `make rebuild` first; it preserves database and avatar volumes.
3. If dependencies seem inconsistent, run `make clean-rebuild`.
4. Use `make clean-runtime` if only Redis presence/cache state is stale.
5. If only the user database is corrupted, use `make reset-user-db`.
6. If only game state is corrupted, use `make reset-game-db`.
7. Use `make full-rebuild-dev` only when all application data may be discarded.

## Why anonymous volumes appear

Docker creates anonymous volumes for container mounts that do not specify a
volume name. Development dependency mounts and old container configurations can
leave them behind. They are disposable when no container is using them:

```bash
docker volume ls
docker volume ls --filter dangling=true
make clean-anonymous-volumes
```