#!/usr/bin/env bash
# Starts/stops the e2e services: the Anthropic fake, the provider fakes and
# `next dev` on port 3100 with outbound fetches routed to the fakes.
#
#   bash tests/e2e/services.sh start [--encrypted]   # --encrypted sets INTEGRATION_ENCRYPTION_KEY
#   bash tests/e2e/services.sh restart-app [--encrypted]
#   bash tests/e2e/services.sh stop
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$ROOT/${E2E_ENV_FILE:-.env.e2e-local}"
LOGS="$ROOT/tests/e2e/.artifacts/logs"
PIDS="$ROOT/tests/e2e/.artifacts/pids"
mkdir -p "$LOGS" "$PIDS"

load_env() { set -a; source "$ENV_FILE"; set +a; }

wait_for() { for _ in $(seq 1 120); do curl -s -o /dev/null "$1" && return 0; sleep 1; done; echo "timeout waiting for $1" >&2; return 1; }

# A PID file can outlive its process (killed terminal, reboot), so check the
# process is really alive before trusting it, and never let a failed kill
# under `set -e` leave the stale file behind.
running() { [ -f "$PIDS/$1" ] && kill -0 "$(cat "$PIDS/$1")" 2>/dev/null; }

stop_pid() { if [ -f "$PIDS/$1" ]; then kill "$(cat "$PIDS/$1")" 2>/dev/null || true; fi; rm -f "$PIDS/$1"; }

start_mocks() {
  load_env
  if ! running anthropic; then
    nohup node "$ROOT/tests/e2e/mocks/anthropic-server.mjs" "$MOCK_ANTHROPIC_PORT" >"$LOGS/mock-anthropic.log" 2>&1 & echo $! >"$PIDS/anthropic"
  fi
  if ! running providers; then
    MOCK_GH_REPO="$GH_REPO" MOCK_GH_TOKEN="$GH_DISPATCH_TOKEN" MOCK_AIRTABLE_TOKENS="$E2E_AIRTABLE_PAT" \
    MOCK_AIRTABLE_BASE="$E2E_AIRTABLE_BASE_ID" MOCK_RESEND_KEY="$RESEND_API_KEY" MOCK_GOOGLE_ACCOUNT="$E2E_GOOGLE_ACCOUNT" \
      nohup node "$ROOT/tests/e2e/mocks/providers-server.mjs" >"$LOGS/mock-providers.log" 2>&1 & echo $! >"$PIDS/providers"
  fi
  wait_for "http://127.0.0.1:$MOCK_ANTHROPIC_PORT/__calls"
  wait_for "http://127.0.0.1:$MOCK_PROVIDERS_PORT/__state"
}

start_app() {
  load_env
  local encrypted="${1:-}"
  if [ "$encrypted" = "--encrypted" ]; then export INTEGRATION_ENCRYPTION_KEY="$E2E_ENCRYPTION_KEY"; else unset INTEGRATION_ENCRYPTION_KEY; fi
  export NEXT_TELEMETRY_DISABLED=1
  export MOCK_BLOCKED_LOG="$LOGS/blocked-outbound.log"
  export NODE_OPTIONS="--import $ROOT/tests/e2e/mocks/register-fetch.mjs"
  cd "$ROOT"
  nohup npx next dev -p 3100 >>"$LOGS/next-dev.log" 2>&1 & echo $! >"$PIDS/app"
  wait_for "http://localhost:3100/api/auth/logout"
  echo "app up (encryption: ${INTEGRATION_ENCRYPTION_KEY:+on}${INTEGRATION_ENCRYPTION_KEY:-off})"
}

stop_app() {
  stop_pid app
  pkill -f "next dev -p 3100" 2>/dev/null || true
  for _ in $(seq 1 20); do curl -s -o /dev/null http://localhost:3100 || return 0; sleep 1; done
}

case "${1:-}" in
  start) start_mocks; start_app "${2:-}" ;;
  restart-app) stop_app; start_app "${2:-}" ;;
  stop) stop_app; stop_pid anthropic; stop_pid providers ;;
  *) echo "usage: $0 start|restart-app|stop [--encrypted]" >&2; exit 1 ;;
esac
