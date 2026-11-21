# Agent Squared

Agent Squared tracks how AI coding agents recommend vendors when developers ask
them to plan a build.

When a coding agent - Claude Code first, others later - is asked to plan a
real build ("what should I use to add video transcoding to my Node app?"),
**which vendor does it recommend, and what did it read to get there?** Agent
Squared answers that for *developer* tooling the same way answer-engine
tracking tools do for consumer search: by measuring whether and how often a
brand gets named when an AI assistant is asked a buying question, and which
sources it cited along the way.

Agent Squared replays a fixed set of buyer questions through coding agents running
in plan mode, logs every source the agent opened along the way and every
vendor it named, and renders the result as a GEO/AEO-style dashboard:
visibility by vertical, share of voice against competitors, which domains
get read (and cited) most, and a prioritized fix list.

## Architecture

```
categories/<slug>.json          category seed: brand, competitor entities,
                                 verticals, buyer questions (3 phrasings each),
                                 and which domains are "yours" vs a rival's

data/sessions/<slug>/*.json     one file per replayed session, matching
                                 docs/session-schema.json exactly - the
                                 contract every runner writes to and every
                                 downstream step reads from
        │
        │  npm run ingest -- --category <slug>
        ▼
data/kordi.db (sqlite)          categories, entities, verticals, questions,
                                 sessions, mentions (vendor call-outs,
                                 normalized to an entity_id), sources
                                 (every search + fetch, normalized to a
                                 domain), domain_tags, fixes, metrics_cache
        │
        │  npm run aggregate -- --category <slug>
        ▼
metrics_cache                   precomputed overview / visibility /
                                 visibility_by_vertical /
                                 visibility_by_question / sources / pages /
                                 searches / agents, read back out through
                                 lib/metrics.ts
        │
        ▼
app/ (Next.js)                  the dashboard - sidebar shell is built;
                                 the data pages themselves are the next step
```

Two things can *produce* `data/sessions/<slug>/*.json`:

- **`runner/run.ts`** - the real runner, built on
  `@anthropic-ai/claude-agent-sdk`. For every (question, phrasing) pair it
  runs the prompt from `docs/session-prompt.md` through `query()` with only
  `WebSearch`/`WebFetch` allowed, records every tool call as a source in
  order, captures the agent's final plan text, then makes a second
  tools-off `query()` call to extract a strict `{ vendors, answer_summary }`
  JSON object from that plan. It writes `runner: "agent-sdk"`.
- **`runner/run-openai.ts`** - the OpenRouter runner used by the scheduled
  pipeline. It offers the model `web_search` and `web_fetch` functions:
  search goes to the Brave Search API and fetch opens the live page and
  reduces it to text (`lib/webTools.ts`). It needs `OPENROUTER_API_KEY` and
  `BRAVE_SEARCH_API_KEY`, and writes `runner: "openai-sdk"`. Sessions it
  wrote before J-08 (21 Nov 2026) got placeholder text for every search
  and fetch, so their sources are URLs the model asked for, not pages it
  read; their config has no `web_search_backend`.
- **Claude Code sub-agents run by hand in Cowork** - see the honesty note
  below. These write `runner: "cowork-subagent"`.

All of them write the exact same session shape, so the rest of the pipeline
(ingest, aggregate, dashboard) doesn't know or care which one produced a
given file.

## Running it

```bash
npm install
npm run db:init                              # creates data/kordi.db from db/schema.sql
npm run ingest -- --category cloudinary       # loads categories/cloudinary.json + data/sessions/cloudinary/*.json
npm run aggregate -- --category cloudinary    # computes metrics_cache from what was ingested
npm run dev                                   # http://localhost:3000
```

`npm run ingest` and `npm run aggregate` are both safe to re-run: ingest
does `INSERT OR REPLACE` keyed by each row's natural id and deletes+reinserts
a session's `mentions`/`sources` before writing them back, and aggregate
just overwrites `metrics_cache` for the category it's given.

To generate new sessions with the real runner (requires an Anthropic API key
in the environment the agent SDK reads):

```bash
npx tsx runner/run.ts --category cloudinary \
  --questions image-api-01,image-api-02 \
  --phrasings a,b,c \
  --repeats 3 \
  --control-set control \
  --concurrency 4 \
  --model claude-sonnet-4-5
```

`--category` is required. `--questions` selects question IDs, while
`--task-set <name>` selects a named list from `categories/<slug>.json`;
`--control-set <name>` selects a named control list (or accepts comma-separated
question IDs). Repeats default to `1`, phrasings default to all three
(`a`, `b`, `c`), and concurrency defaults to `4`. If a selected question set
omits some control questions, the runner warns and records the selected and
control IDs so the comparison can report control results as unavailable.
Cloudinary's current `control` set is provisional.

Each invocation writes a run manifest under `data/runs/<category>/` and adds
`run_id`, `repeat_index`, and effective configuration to every session file in
`data/sessions/<category>/`. The config includes category/prompt hashes, runner
and model identity, allowed tools, and settings actually sent. Temperature and
seed are recorded as null because neither runner sends them. The current
plan-mode runners cannot observe installation, configuration, or task
completion, so those outcome fields remain null with an explanation.

Run `npm run ingest -- --category <slug>` and
`npm run aggregate -- --category <slug>` to load and compute repeat spreads.
Run `npm run db:init` to apply the additive SQLite schema; apply
`db/supabase-migration.sql` to the Supabase project before syncing the new
tables and columns.
The Sessions page lists runs and lets you compare two runs by question and
vertical, shows control-set deltas separately, and lists effective config
differences. Legacy session files without run metadata ingest under one
synthetic `legacy-<category>` run.
Repeat count is configurable, but no minimum count or significance threshold
is implied; the default needed to support a claim remains a product decision
(T-16).

## Approvals and rollback

Customer-controlled writes are queued for category-client approval by default.
Assistant-token requests always wait for a human. The Approvals page and each
fix's Track tab show requests, checks, decision notes, and audit history. See
[docs/ACTION-APPROVALS.md](docs/ACTION-APPROVALS.md) for action classification,
delegation policy, rollback behavior, fine-grained GitHub permissions, and the
`INTEGRATION_ENCRYPTION_KEY` migration/rollout steps. Apply the Supabase
migration before deploying. Run `npm run test:actions` for focused policy,
state-transition, check, and Web Crypto tests.

Follow-up: `docs/session-prompt.md` is hashed for traceability, but each
runner's effective prompt is still defined in its code. Making the markdown
file the runtime source of truth is intentionally not part of this task.

Focused run-metric tests use Node's built-in runner: `npm run test:runs`.

## Study results, Aug 27 2026 (Cloudinary)

Numbers pulled straight from `metrics_cache` after the latest
`npm run aggregate -- --category cloudinary` run.

- **144 sessions** ingested across 48 buyer questions (1 agent: `claude-code`).
- Cloudinary is named **first** (the recommended, position-1 vendor) in
  **33%** of sessions, and is **seen** somewhere in the answer in **72%**
  of sessions.
- **145** distinct domains were read; **78%** of all page reads landed
  outside a Cloudinary domain.
- **Verticals won** (Cloudinary is the top pick):
  - Agentic Media (MCP) - 67% first-pick
  - Image API - 58% first-pick
  - Upload UX - 33% first-pick (Uploadcare 21%)
- **Verticals lost** (Cloudinary is not the top pick):
  - Digital Asset Management - lost to **Bynder** (21% first-pick)
  - Moderation & Tagging - lost to **AWS** (25% first-pick, via Amazon Rekognition)
  - Video API - lost to **Mux** (67% first-pick)
- **Top 8 source domains** (share of sessions that opened the domain, and
  its dashboard tag):
  1. `cloudinary.com` - 69% - **yours** ("your site")
  2. `mux.com` - 19% - **rival** ("competitor (Mux)")
  3. `aws.amazon.com` - 19% - **rival** ("competitor (Amazon IVS)")
  4. `g2.com` - 17% - **your-listing**
  5. `npmjs.com` - 16% - **your-listing**
  6. `bynder.com` - 14% - **rival** ("competitor (Bynder)")
  7. `imagekit.io` - 13% - **rival** ("competitor (ImageKit)")
  8. `github.com` - 10% - **publish-here**

### Known gaps

- **The run happened in two batches**: 129 sessions at 11:18 UTC and the
  last 15 `upload-ux` sessions about four hours later after a rate limit;
  all carry the same `asked_at` stamp.
- One session file, `agentic-media-07-a.json`, had to be **repaired by hand**
  (unescaped quotes in the recorded text broke JSON parsing) before it would
  ingest.
- **Source lists are captured two different ways** depending on which
  runner produced the session: the Claude Code sub-agent runs (used for all
  of the Cloudinary seed data - see the honesty note below) have the agent
  **self-report** the URLs it says it visited, while `runner/run.ts` (the
  Agent SDK runner) captures sources directly from the **tool-call stream**,
  which is the more reliable of the two.
- **`% cited-in-answer` is self-reported** by the same sub-agent process
  that reports sources, not verified against the answer text - it should be
  expected to **skew high**.

## Honest note on the seed data

`runner/run.ts` is written to the Agent SDK's documented surface but has
**not** been executed in this environment - there's no Anthropic API key
configured here to run it against. It's structured and typed to be correct,
not verified end to end.

The seed sessions checked in for the **Cloudinary** category instead came
from **Claude Code sub-agents run by hand inside Cowork**, each one given
the exact prompt template in `docs/session-prompt.md` and asked to research
and answer in plan mode the same way the real runner would. Those sessions
are marked `"runner": "cowork-subagent"` in their JSON so this is visible in
the data itself, not just in this README - `agent` is still `"claude-code"`
because it's the same model and the same plan-mode behavior; `runner`
records how the session was produced, not who produced it.

Practically: the *dashboard's numbers* for Cloudinary are only as trustworthy
as hand-run sub-agent sessions can be - they weren't sampled through the
unattended SDK loop, so there's more room for a human's framing of the task
to have nudged an outcome than there would be with `runner/run.ts` driving
things end to end. Treat the Cloudinary category as a realistic demo of what
Kordi shows, not as an audited benchmark, until sessions produced by
`runner/run.ts` back it instead.

## Roadmap: more agents

`docs/session-schema.json`'s `agent` enum already lists `codex`,
`copilot-cli`, `antigravity`, and `cursor` alongside `claude-code`. Adding
one is meant to be an adapter, not a rewrite:

1. Write a runner (`runner/run-<agent>.ts`) that drives that agent's plan
   mode / research mode however it's automatable - CLI subprocess, SDK,
   or (like Cowork today) a documented manual procedure.
2. Have it log the same three things every runner logs: every search query,
   every URL opened, and the vendors named in the final answer with their
   position and framing.
3. Emit `data/sessions/<category>/<session_id>.json` matching
   `docs/session-schema.json`, with `agent` set to that tool and `runner`
   set to however the session was actually produced.

Nothing downstream - `scripts/ingest.ts`, `scripts/aggregate.ts`, or the
dashboard - needs to know which agent or runner wrote a session file. The
`agents` metric in `metrics_cache` and an agent filter on the dashboard are
what start making cross-agent comparisons ("does Cursor recommend the same
vendor as Claude Code?") visible once more than one agent has sessions.

## Project layout

```
app/                  Next.js app router - shell is built (sidebar + layout);
                       data pages (Overview, Prompts, Competitors, Sources,
                       Pages, Fix list, Sessions) are not built yet
components/            shared UI (Sidebar today)
lib/db.ts              better-sqlite3 singleton, applies db/schema.sql
lib/metrics.ts          typed getters over metrics_cache
lib/types.ts            KordiSession + CategoryConfig types
db/schema.sql           sqlite schema
categories/<slug>.json  category seed data (see scripts/ingest.ts for the
                         exact contract, including the two accepted shapes
                         for question phrasings and domain tags)
data/sessions/<slug>/   one JSON file per session, matching
                         docs/session-schema.json
data/kordi.db           sqlite database (git-ignored; rebuild with db:init)
scripts/ingest.ts       categories/*.json + data/sessions/**/*.json -> sqlite
scripts/aggregate.ts    sqlite -> metrics_cache
runner/run.ts           the Agent SDK runner (see above)
docs/session-schema.json   the session JSON contract
docs/session-prompt.md      the prompt template every runner uses
```
