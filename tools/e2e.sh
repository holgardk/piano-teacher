#!/bin/bash
# Runs the browser tests, each against its own server with an empty database. `npm run e2e` builds the web app first.
# Usage: tools/e2e.sh [test.mjs ...]        (default: all tools/e2e-*.mjs; screenshots go to $SHOTS, or ./shots)
# Needs Playwright's Chromium once: npx playwright-core install chromium
set -uo pipefail
cd "$(dirname "$0")/.."

PORT=${PORT:-8090}
SHOTS=${SHOTS:-shots}
export NODE_TOKEN=e2etoken
[ $# -gt 0 ] || set -- tools/e2e-*.mjs
mkdir -p "$SHOTS"
TMP=$(mktemp -d)
server=
trap '[ -z "$server" ] || kill "$server"; rm -rf "$TMP"' EXIT

failed=()
for test in "$@"; do
  echo "== $test"
  data=$TMP/$(basename "$test" .mjs)
  mkdir -p "$data/pics"
  base64 -d >"$data/pics/nursery-humpty.png" <<<'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' # one pixel
  PORT=$PORT DB_PATH=$data/piano.db node --import tsx server/index.ts >"$data/server.log" 2>&1 &
  server=$!
  for _ in $(seq 60); do curl -sf "localhost:$PORT/api/health" >/dev/null && break; sleep 0.25; done
  if ! kill -0 "$server" 2>/dev/null; then # an old server may be answering on this port
    cat "$data/server.log"
    server=
    exit 1
  fi
  node "$test" "http://localhost:$PORT" "$SHOTS" || failed+=("$test")
  kill "$server"
  wait "$server" 2>/dev/null
  server=
done

[ ${#failed[@]} -eq 0 ] && echo "all browser tests passed" || { echo "FAILED: ${failed[*]}"; exit 1; }
