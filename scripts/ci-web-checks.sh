#!/usr/bin/env bash
# Builds apps/web, serves it with `astro preview`, then runs the JSON-LD and layout checks.
# Run from anywhere after `npm ci`. Playwright is not a repo dependency (see ADR-0020), so this installs
# a pinned version without touching package.json or the lockfile.
set -euo pipefail
cd "$(dirname "$0")/.."
PLAYWRIGHT_VERSION=1.66.0
PORT=4321
export BASE="http://127.0.0.1:${PORT}"

npm run build -w @getopenhire/web
cd apps/web
node scripts/check-jsonld.mjs

if ! node -e "require('playwright')" 2>/dev/null; then
  npm install --no-save --no-package-lock --no-audit --no-fund --prefix ../.. "playwright@${PLAYWRIGHT_VERSION}"
fi
# --with-deps needs root/sudo for apt packages; CI runners have both. Locally pass PW_NO_DEPS=1.
if [ "${PW_NO_DEPS:-}" = "1" ]; then npx playwright install chromium; else npx playwright install --with-deps chromium; fi

npm run preview >preview.log 2>&1 &
preview_pid=$!
trap 'kill "$preview_pid" 2>/dev/null || true; rm -f preview.log' EXIT
for _ in $(seq 1 30); do
  curl -fsS "$BASE/" >/dev/null 2>&1 && break
  kill -0 "$preview_pid" 2>/dev/null || { cat preview.log; echo "astro preview exited early" >&2; exit 1; }
  sleep 1
done
curl -fsS "$BASE/" >/dev/null || { cat preview.log; echo "astro preview did not come up" >&2; exit 1; }

node scripts/check-layout.mjs
