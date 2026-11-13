# P-01 / T-05 end-to-end checks

Rerunnable `node:test` scripts that call the running app with `fetch`. No other test framework (that is T-18).

## Modes

| Mode | Env file | Supabase | LLM + providers |
|---|---|---|---|
| Local (default) | `.env.e2e-local`, generated | Local Supabase stack in Docker | Local fakes: `mocks/anthropic-server.mjs`, `mocks/providers-server.mjs` |
| Hosted staging | `.env.staging`, filled in by hand | Staging project | Real sandboxes (real spend) |

In local mode, `register-fetch.mjs` is preloaded into `next dev`. It sends the app's hard-coded GitHub, Airtable, Resend, Slack and Google URLs to the fakes, and blocks every other external host. No application code is changed. The Agent SDK runner reaches the Anthropic fake through `ANTHROPIC_BASE_URL`.

## Run

```bash
bash tests/e2e/run-all.sh            # setup + services + every scenario file
bash tests/e2e/services.sh stop      # stop the fakes and next dev
npx -y supabase@2.122.0 stop --workdir tests/e2e/local-stack   # stop the stack
```

The current user needs Docker access (`sudo usermod -aG docker $USER`). If the active Docker context is Docker Desktop and Desktop isn't running, prefix commands with `DOCKER_HOST=unix:///var/run/docker.sock`.

`setup-local.sh` works around a known migration bug on empty databases (see H2 in `docs/test-reports/p01-t05-e2e.md`) by applying the file tolerantly once, then strictly.

Workers runtime check (B1/B2): run `npx opennextjs-cloudflare build --dangerouslyUseUnsupportedNextVersion` from the main checkout (not a worktree), write the e2e values plus `INTEGRATION_ENCRYPTION_KEY` to `.dev.vars`, start `npx wrangler dev --local --port 8787`, then run `30-workers-preview.test.ts` with `E2E_BASE_URL=http://127.0.0.1:8787`. Delete `.dev.vars` afterwards.

## Safety

- Every write first calls `assertStaging()`. It stops if `SUPABASE_URL` differs from `E2E_EXPECTED_SUPABASE_URL`, equals the production URL, or `GH_REPO` is the main repo.
- Runner sessions run in git worktrees under `.artifacts/worktrees`, so committed `data/sessions` is never modified.
- `.artifacts/` holds raw captures (`captures.jsonl`), structured evidence (`evidence.jsonl`), service logs and the created-items registry. It is gitignored.
