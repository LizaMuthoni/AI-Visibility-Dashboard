#!/usr/bin/env bash
# Full P-01/T-05 e2e run against the local stack + fakes.
#   bash tests/e2e/run-all.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export E2E_ENV_FILE="${E2E_ENV_FILE:-.env.e2e-local}"
cd "$ROOT"
bash tests/e2e/setup-local.sh || exit 1
bash tests/e2e/services.sh start
for f in 05-setup 00-preflight 10-p01-runs 20-t05-actions 90-secrets; do
  node --import tsx --test --test-concurrency=1 --test-reporter=spec "tests/e2e/$f.test.ts" 2>&1 | tee "tests/e2e/.artifacts/$f.out"
done
