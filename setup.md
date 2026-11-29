## 1. Create env variables (check .env.example)

## 2. make dev

## 3. Database Setup (intialize)
The user database image (`db/user/Dockerfile`) applies `db/schema.sql` and creates the first admin from `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`. This only happens when the `postgres_data` volume is first created. For an existing volume, run `make reset-user-db` (this deletes user data).

Skip admin creation by leaving `ADMIN_PASSWORD` empty. Then the schema is still applied, but no admin account exists.

To apply the schema manually instead (for example on an existing volume):
```bash
docker compose exec -T postgres psql -U your_db_user -d your_db_name < db/schema.sql
```

## HTTPS

The browser reaches the app only through a Caddy reverse proxy (`caddy/Caddyfile`) at `https://localhost:8443`. Plain HTTP on port 8080 redirects to HTTPS. Ports 8443 and 8080 are used instead of 443 and 80 so rootless Docker can publish them. Services behind Caddy (web, user, game, Redis, Postgres) stay on plain HTTP inside the Compose network.

Caddy signs the certificate with its own local CA, so browsers and curl do not trust it yet. Once the stack is up and has served at least one HTTPS request (for example `curl -k https://localhost:8443/`), export the root certificate. Write it outside the repository so it is never committed:

```bash
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ~/caddy-local-root.crt
```

Check that it is the Caddy root (subject `CN = Caddy Local Authority - ... Root`):

```bash
openssl x509 -in ~/caddy-local-root.crt -noout -subject -enddate
```

Trust it in Chrome (Linux):

1. Open `chrome://settings/certificates` (or Settings → Privacy and security → Security → Manage certificates).
2. Open the **Authorities** tab and click **Import**.
3. Select `~/caddy-local-root.crt`.
4. Tick **Trust this certificate for identifying websites** and click OK.
5. Fully restart Chrome, then open `https://localhost:8443`.

Chrome on Linux uses the per-user NSS store (`~/.pki/nssdb`), so the trust applies only to your user. Firefox has its own store under Settings → Privacy & Security → View Certificates → Authorities.

Point curl at the root for the smoke tests:

```bash
CURL_CA_BUNDLE=$HOME/caddy-local-root.crt ./tests/totp/totp_smoke_test.sh
```

Do not import any `caddy-root.crt` file from the repository root. Only the Caddy root exported above is valid for this stack.

The GitHub OAuth app's authorization callback URL must be `https://localhost:8443/api/auth/oauth/callback`. Set this manually in the GitHub app settings. `NUXT_OAUTH_REDIRECT_URI` in `.env` must match.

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