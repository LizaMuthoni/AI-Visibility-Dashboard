# AgentSq

AgentSq measures how AI coding agents recommend vendors when developers
ask them to plan a build, and turns the gaps into fixes a team can work through
to a measured result.

A fixed set of buyer questions ("what should I use to add video transcoding to my
Node app?") is replayed through coding agents running in plan mode. Every source
the agent opened and every vendor it named is logged. The dashboard shows
visibility by vertical, share of voice against competitors, which domains agents
read, and a prioritised fix list.

## What the numbers mean

| Measure | Definition | Status |
| --- | --- | --- |
| Recommended first | The brand is position 1 in the answer and framed as the recommendation. | Measured |
| Seen | The brand is named anywhere in the answer. | Measured |
| Install-ready | The answer includes a concrete install snippet for the brand. The plan says how to install; nothing was installed. | Measured |
| Installed / task completed | An agent actually carried out the plan. Studies run in plan mode, so these are recorded as "not measured". | Not measured |

Position 1 is a recommendation, not an install. Do not describe "Recommended
first" as installs.

## Fix workflow

Every fix has a stable ID (`fx_` plus ten hex characters, derived from category
and title and pinned in `data/fixes/<category>.json`). The ID survives re-ingest,
edits and new studies. The dashboard, connected assistants, handoffs and
activation requests all use it. The legacy `category:title` reference and a bare
title are still accepted.

Four things are tracked separately, and none implies another:

1. **Status**: open, in progress, done, ignored.
2. **Workflow stage**: handoff sent, draft returned, change implemented.
3. **Route attempts**: each try by a route (AgentSq agent, your own
   LLM, activation team) with owner, stage timestamps and output references.
   Switching route keeps earlier attempts as "superseded".
4. **Measured outcome**: from a linked retest: not measured, pending, improved,
   no change, regressed. Marking a fix Done does not mean visibility improved.

Outbound actions (GitHub issue, help email) are idempotent: a second click
returns the existing issue or request instead of creating another.

## Architecture

```
categories/<slug>.json        category seed: brand, competitors, verticals, questions
data/sessions/<slug>/*.json   one file per replayed session (docs/session-schema.json)
data/fixes/<slug>.json        authored fixes, each with a pinned fix id
        |
        |  npm run ingest -- --category <slug>
        v
data/kordi.db (SQLite)        local working copy (legacy filename)
        |
        |  syncs to Supabase (lib/syncRawData.ts)
        v
Supabase (Postgres + Auth)    production store; read server-side with the service role
        |
        v
app/ (Next.js 15, React 19)   dashboard, deployed to Cloudflare Workers via OpenNext
```

- `runner/run-openai.ts` (OpenRouter) and `runner/run.ts` (Claude Agent SDK)
  produce session files. The OpenRouter runner searches with OpenRouter's own
  web search tool (`lib/openrouterSearch.ts`: the provider's native search, or
  Exa) and `web_fetch` opens the live page (`lib/webTools.ts`), so it needs
  only `OPENROUTER_API_KEY`. OpenRouter doesn't return the search query text,
  so these sessions record searches without a query. Sessions written before
  21 Nov 2026 got placeholder search and fetch results (their config has no
  `web_search_backend`).
- `scripts/aggregate.ts` computes metrics and appends a `metrics_snapshots` row.
- `lib/mcpTools.ts` backs the AgentSq Plugin (MCP): a connected assistant
  can read fixes, fetch a handoff, return a draft and report status. Tokens are
  scoped to one category.
- `lib/actionService.ts` runs outbound actions with approval, audit and
  idempotency.

## Running locally

```bash
npm install
cp .env.example .env.local     # OPENROUTER_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
npm run db:init
npm run ingest -- --category cloudinary
npm run aggregate -- --category cloudinary
npm run dev                    # http://localhost:3000
```

Ingest is safe to re-run. Scripts that talk to Supabase need
`--env-file=.env.local` (the npm scripts set it where required).

## Database changes

`db/supabase-migration.sql` is idempotent. Run it in the Supabase SQL editor
after pulling. Then:

```bash
npm run check:rls              # fails if any table is readable with the anon key
npm run ingest -- --category <slug>   # per category, populates fixes.fix_id
```

All tables are read server-side with the service role. No table may have a
public read policy, because rows from every customer category live in the same
tables.

## Checks

```bash
npx tsc --noEmit -p tsconfig.json
npm test                       # every lib/**/*.test.ts
npm run test:fixids
npm run test:fixes
npm run test:actions
npm run test:runs
npm run check:rls
npm run build
```

## Deploy

```bash
npm run deploy                 # OpenNext build + wrangler deploy (app.agentsq.co)
```

Deploying is independent of git. See `docs/CLOUDFLARE-DEPLOY.md`.

## Docs

- `docs/session-schema.json`: session file contract
- `docs/session-prompt.md`: the prompt the runners use
- `docs/ACTION-APPROVALS.md`: which outbound actions need approval, audit and rollback
- `docs/CLOUDFLARE-DEPLOY.md`: Workers deployment notes

Some older files under `docs/` and the data file `data/kordi.db` use the
earlier project name "Kordi". The product name is AgentSq.
