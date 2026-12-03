.PHONY: help \
	dev dev-view logs prod \
	stop stop-prod down restart restart-prod \
	rebuild rebuild-prod \
	clean-rebuild clean-rebuild-prod \
	full-rebuild full-rebuild-prod \
	no-cache-rebuild \
	clean-cache \
	reset-all-data init-db  \
	flush-redis caddy-cert trust-cert \
	test test-auth-restart test-user-service \
	help

# ---------HELP-------------
help:
	@printf '\n\033[1;36mDevelopment\033[0m\n'
	@printf '  \033[2;37m%-24s\033[0m %s\n' \
		"dev"              "Start development with hot reload" \
		"dev-view"         "Run development interactively with exposed ports" \
		"logs"             "Follow development logs" \
		"prod"             ""

	@printf '\033[1;36mLifecycle\033[0m\n'
	@printf '  \033[2;37m%-24s\033[0m %s\n' \
		"stop"             "Stop development containers" \
		"stop-prod"        "" \
		"down"             "Stop and remove development containers" \

	@printf '\033[1;36mData & Maintenance\033[0m\n'
	@printf '  \033[2;37m%-24s\033[0m %s\n' \
		"init-db"           "Initialize database schemas" \
		"reset-all-data"    "Delete persistent application data and reinitialize databases" \
		"clean-cache"       "Remove disposable dependency volumes" \
		"flush-redis"       "Clear Redis database cache" \
		"caddy-cert"        "Export Caddy's root CA (caddy-root.crt)" \
		"trust-cert"        "Export and trust Caddy's root CA in Chrome (redo after a volume reset)"

	@printf '\033[1;36mTesting\033[0m\n'
	@printf '  \033[2;37m%-24s\033[0m %s\n' \
		"test"              "Run automated tests" \
		"test-user-service" "Run user service integration tests on a throwaway stack" \
		"test-auth-restart" "Test authentication across container restarts"

	@printf '\n\033[1;36mRebuilds\033[0m\n'
	@printf '  \033[32m%-24s\033[0m %s\n' \
		"restart"           "When observing weird behaviour or temporary problems, no build" \
		"rebuild"           "After Dockerfile or application image changes" \
		"rebuild-prod"      ""
	@printf '  \033[33m%-24s\033[0m %s\n' \
		"clean-rebuild"     "When dependency volumes might be stale" \
		"clean-rebuild-prod" "" \
		"no-cache-rebuild"  "When Docker build cache might cause problems"
	@printf '  \033[31m%-24s\033[0m %s\n' \
		"full-rebuild"      "Rebuild from scratch, deleting persistent data" \
		"full-rebuild-prod" ""

	@printf '\n'

# Development
dev: stop-prod
	docker compose --profile dev up -d --build web-dev caddy-dev

dev-view: stop-prod
	docker compose --profile dev up --build web-dev caddy-dev

# Logs
logs:
	docker compose --profile dev logs -f user-dev postgres

# Production
# prod: stop
# # 	bash ./setup.sh --if-needed
# 	@docker compose up -d --build web caddy && \
# 		printf '\n\n\033[0;36mProduction site: https://localhost\033[0m\n'
prod:
	@if [ ! -f .env ]; then \
		printf '\033[0;35mMissing root .env. Copy .env.example to .env and enter your values before running make prod.\033[0m\n' >&2; \
		exit 1; \
	fi
	$(MAKE) stop
	@docker compose up -d --build web caddy && \
	$(MAKE) trust-cert && \
	set -a && . ./.env && set +a && \
	printf '\n\n\033[0;36mProduction site: https://%s%s\033[0m\n' \
		"$${SITE_ADDRESS:-localhost}" \
		"$$([ "$${HTTPS_PORT:-443}" = 443 ] || echo :$${HTTPS_PORT})"

# Stop / Down
stop:
	docker compose --profile dev stop

stop-prod:
	docker compose stop

down:
	docker compose --profile dev down --remove-orphans
	docker compose down --remove-orphans

# Restart existing containers without build, dev version restarts with dev-view version
restart: stop
	docker compose --profile dev up web-dev caddy-dev
	
restart-prod: stop-prod
	docker compose up web caddy

# ---------Rebuilds-------------
# Normal rebuild: stops containers and recreates them, but keeps every named volume
rebuild: stop-prod
	docker compose --profile dev up -d --build --force-recreate web-dev caddy-dev

rebuild-prod: stop
	docker compose up -d --build --force-recreate web caddy

# Clean dependency volumes and rebuild
clean-rebuild: stop
	$(MAKE) clean-cache
	$(MAKE) rebuild

clean-rebuild-prod: stop-prod
	$(MAKE) clean-cache
	$(MAKE) rebuild-prod

# Full, detructive rebuild with data loss
full-rebuild:
	$(MAKE) reset-all-data
	$(MAKE) rebuild

full-rebuild-prod:
	$(MAKE) reset-all-data
	$(MAKE) rebuild-prod

# Completely bypass Docker build cache
no-cache-rebuild: stop
	$(MAKE) clean-cache
	docker compose --profile dev build --no-cache web-dev
	docker compose --profile dev up -d --force-recreate web-dev caddy-dev
	$(MAKE) restart

no-cache-rebuild-prod: stop-prod
	$(MAKE) clean-cache
	docker compose build --no-cache web
	docker compose up -d --force-recreate web caddy
	$(MAKE) restart

# ---------Helpers-------------
# Remove disposable dependency caches only
clean-cache:
	$(MAKE) stop
	$(MAKE) stop-prod
	docker volume rm \
		transcendence_web_node_modules \
		transcendence_user_node_modules \
		transcendence_game_node_modules 2>/dev/null || true

# Resetting all data
reset-all-data:
	$(MAKE) down
	docker volume rm transcendence_postgres_data 2>/dev/null || true
	docker volume rm transcendence_game_data 2>/dev/null || true
	docker volume rm transcendence_avatars 2>/dev/null || true
	$(MAKE) init-db

# Initialize both database schemas after a database volume is recreated.
init-db:
	docker compose up -d user-db game-db
	@until docker compose exec -T user-db pg_isready \
		-U "$$(docker compose exec -T user-db printenv POSTGRES_USER)" \
		-d "$$(docker compose exec -T user-db printenv POSTGRES_DB)"; do sleep 1; done
	docker compose exec -T user-db sh -c \
		'psql -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < db/schema.sql

	@until docker compose exec -T game-db pg_isready \
		-U "$$(docker compose exec -T game-db printenv POSTGRES_USER)" \
		-d "$$(docker compose exec -T game-db printenv POSTGRES_DB)"; do sleep 1; done
	cat db/game/games.sql db/game/companies.sql \
		db/game/rounds.sql db/game/round_results.sql | \
		docker compose exec -T game-db sh -c \
		'psql -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

# ---------Testing-------------
test:
	docker compose --profile test run --rm -T web-tester

# Runs against its own database and Redis in a separate Compose project, so it is safe next to a running stack.
# The stack is removed afterwards, also when tests fail.
USER_TEST_COMPOSE = docker compose -p transcendence-user-test --profile user-test
test-user-service:
	$(USER_TEST_COMPOSE) build user-test-db user-test user-tester
	@$(USER_TEST_COMPOSE) run --rm -T user-tester; status=$$?; \
		$(USER_TEST_COMPOSE) down -v --remove-orphans; \
		exit $$status

# Requires TEST_AUTH_USERNAME and TEST_AUTH_PASSWORD for an existing test user.
# This target intentionally stops and starts the development Compose stack.
test-auth-restart:
	@bash web/test/e2e/auth-session-restart.sh

# Export Caddy's local root CA (from whichever caddy service is running) to import into the browser
caddy-cert:
	@svc=$$(docker compose --profile dev ps --services --status running | grep '^caddy' | head -n 1); \
	if [ -z "$$svc" ]; then echo "No caddy service is running: start the stack first." >&2; exit 1; fi; \
	docker compose --profile dev cp $$svc:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt && \
		printf '\033[0;36mRoot CA written to ./caddy-root.crt\033[0m\n'

# Export the root CA and trust it in Chrome/Chromium (NSS database). Repeat after the caddy_data volume was recreated.
trust-cert: caddy-cert
	@bash caddy/trust-cert.sh ./caddy-root.crt

# Just in case runtime has issues with cached data
flush-redis:
	docker compose exec -T redis sh -c 'REDISCLI_AUTH="$$(cat /run/secrets/redis_password)" redis-cli FLUSHDB'
