#!/bin/sh
# Runs the daily flows (e2e/*.spec.ts) on the running stack, with Playwright and Chromium in a
# container that shares the web container's network. On the host, Chromium drops its requests
# (ERR_NETWORK_CHANGED) each time another job starts or stops a container.
#
#   deploy/e2e.sh [playwright options]
#
# The stack keeps its default APP_URL: in that network web is http://localhost:8080.
set -eu
cd "$(dirname "$0")/.."
version="$(node -p "require('@playwright/test/package.json').version")"
stack() { docker compose -f deploy/docker-compose.yml --env-file deploy/.env "$@"; }
ui="$(stack ps -q ui)"
[ -n "$ui" ] || { echo "the stack is not running" >&2; exit 1; }
port="$(stack exec -T tms printenv PORT)"

# As the caller, so the results aren't root's.
exec docker run --rm --init --shm-size=1g \
  --network "container:$ui" \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:$PWD" -w "$PWD" \
  -e CI -e GITHUB_WORKSPACE \
  -e E2E_BASE_URL=http://localhost:8080 \
  -e E2E_PLUGIN_URL="http://tms:$port" \
  "mcr.microsoft.com/playwright:v$version-noble" \
  node_modules/.bin/playwright test -c e2e/playwright.config.ts "$@"
