#!/usr/bin/env bash
# Runs the web vitest suite in the same image the `web-tester` service uses (node 24),
# so it works on hosts with an old or missing Node. Usage: web/test/run-in-docker.sh [vitest args]
set -Eeuo pipefail
cd "$(dirname "$0")/.."
exec docker run --rm -v "$PWD":/app -w /app \
  -e NUXT_TOKEN_SECRET=test-secret \
  -e NUXT_SESSION_PASSWORD=0123456789abcdef0123456789abcdef \
  node:24.23-alpine3.24 npx vitest run "$@"
