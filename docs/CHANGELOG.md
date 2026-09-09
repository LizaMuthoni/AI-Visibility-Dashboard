# Aligned Visibility: Complete Changelog

## Schema & Database Changes

### SQLite Database (`db/schema.sql`)
**Status**: No changes needed — existing schema is compatible

Current tables:
- `categories` — brand, competitor entities
- `entities` — vendors by category
- `verticals` — buyer question categories
- `questions` — buyer research questions
- `sessions` — agent runs (new fields added via JSON)
- `mentions` — vendor mentions/recommendations
- `sources` — URLs fetched/searched
- `domain_tags` — domain classification
- `fixes` — priority fix recommendations
- `metrics_cache` — precomputed metrics (local)

### Supabase PostgreSQL (`db/supabase-migration.sql`)
**Status**: NEW TABLE CREATED

Added:
```sql
CREATE TABLE metrics_cache (
  category TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  computed_at TIMESTAMP NOT NULL,
  PRIMARY KEY (category, key)
);
```

With RLS policies:
- Public read access
- Service role write access

### KordiSession Type (`lib/types.ts`)
**Status**: No breaking changes

Existing `AgentName` enum now compatible with:
- `"claude-code"` (Claude)
- `"openai"` (NEW - OpenAI)
- Other agents already in registry (codex, cursor, cline, etc.)

---

## Code Changes

### Environment & Configuration

#### `.env.local` (NEW)
```
ANTHROPIC_API_KEY=sk-...
OPENAI_API_KEY=sk-...
SUPABASE_URL=https://...supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

#### `.env.example` (NEW)
Template for others to configure

#### `package.json` (MODIFIED)
Added dependencies:
```json
{
  "@supabase/supabase-js": "^2.43.0",
  "openai": "^4.71.0"
}
```

---

### Runners

#### `runner/run.ts` (MODIFIED)
**Changes:**
- Added `.env.local` loading
- Added `ANTHROPIC_API_KEY` validation
- Updated comments to reflect environment-based auth
- No breaking changes to logic

**Before:**
```ts
// Script is NOT executed (no API key configured)
import { query } from "@anthropic-ai/claude-agent-sdk";
```

**After:**
```ts
// Load .env.local, validate ANTHROPIC_API_KEY
if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  // parse env vars
}
if (!process.env.ANTHROPIC_API_KEY) {
  throw new Error("Missing ANTHROPIC_API_KEY");
}
```

#### `runner/run-openai.ts` (NEW)
**Purpose**: OpenAI equivalent of Claude runner

**Features:**
- Uses OpenAI API with function calling
- Implements `web_search` and `web_fetch` as functions
- Produces identical `KordiSession` JSON as Claude runner
- Sets `agent: "openai"` in session

**Key differences from Claude runner:**
- `client.messages.create()` instead of `query()`
- Tool calls are extracted from `response.content`
- Function results fed back in next message

---

### Scripts

#### `scripts/aggregate.ts` (MODIFIED)
**Changes:**
- Made function `async`
- Added Supabase client lazy-loading
- Added `writeAndSync()` helper that:
  1. Writes to local SQLite
  2. Attempts async sync to Supabase
  3. Logs errors but doesn't fail

**New code:**
```ts
// Lazy-load Supabase
let syncMetricToSupabase = null;
async function loadSupabaseIfAvailable() {
  if (!process.env.SUPABASE_URL) return;
  const supabaseModule = await import("../lib/supabase.js");
  syncMetricToSupabase = supabaseModule.syncMetricToSupabase;
}

// In aggregateCategory():
const writeAndSync = async (key, value) => {
  write.run(slug, key, JSON.stringify(value), now);
  if (syncMetricToSupabase) {
    await syncMetricToSupabase(slug, key, value);
  }
};
```

**All 9 metrics now synced:**
- overview
- visibility
- visibility_by_vertical
- visibility_by_question
- sources
- tag_summary
- pages
- searches
- agents

---

### Libraries

#### `lib/supabase.ts` (NEW)
**Purpose**: Supabase client singleton + sync helpers

**Exports:**
```ts
export const supabase = createClient(url, key);

export async function syncMetricToSupabase(
  category: string,
  key: string,
  value: unknown
): Promise<void>

export async function syncAllMetricsToSupabase(
  category: string,
  metrics: Record<string, unknown>
): Promise<void>
```

**Uses service role key** (only for backend/scripts)

---

### CI/CD

#### `.github/workflows/run-analysis.yml` (NEW)
**Purpose**: GitHub Actions workflow for agent runs

**Triggers:**
- Manual trigger only (`workflow_dispatch`)

**Inputs:**
- `category` — which category to analyze
- `runner` — claude, openai, or both
- `questions` — optional specific questions
- `phrasings` — a,b,c or subset

**Steps:**
1. Check out code
2. Set up Node.js
3. Install dependencies
4. Initialize SQLite
5. Run Claude runner (if selected)
6. Run OpenAI runner (if selected)
7. Ingest sessions
8. Aggregate metrics (syncs to Supabase)
9. Upload artifacts

**Secrets used:**
- `ANTHROPIC_API_KEY`
- `OPENAI_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

---

### Documentation

#### `docs/SETUP-GUIDE.md` (NEW)
Complete step-by-step guide:
- Supabase setup
- GitHub secrets
- Local testing
- GitHub Actions testing
- Troubleshooting

#### `docs/INTEGRATION-SUMMARY.md` (NEW)
High-level overview of what was implemented

#### `docs/QUICK-REFERENCE.md` (NEW)
Command cheatsheet for common tasks

---

## Data Flow Changes

### Before
```
Local Runner
    ↓
SQLite (local only)
    ↓
Metrics (local only)
    ↓
Dashboard (reads local DB)
```

### After
```
Local Runner / GitHub Actions Runner (Claude or OpenAI)
    ↓
SQLite (local) ← sessions/mentions/sources
    ↓
Aggregate Script
    ├→ Compute metrics (local SQLite)
    └→ Sync metrics (Supabase in parallel)
    ↓
Dashboard (can now read Supabase)
```

---

## Agent Support Changes

### Before
- Only Claude Code supported
- Sessions marked `agent: "claude-code"`
- `runner: "cowork-subagent"` (manual sub-agents)

### After
- Claude Code + OpenAI both production-ready
- Sessions marked `agent: "claude-code"` or `agent: "openai"`
- Both use `runner: "agent-sdk"` (SDK runners)
- Type system already supports 12+ agents (Cursor, Codex, etc.)

---

## Real-Time Visibility Changes

### Before
- Had to manually check metrics in dashboard
- No visibility into sync status
- No timestamp of last update

### After
- `computed_at` timestamp in every metric
- Supabase has exact time each metric was synced
- Can filter by date range
- (Still need: real-time UI subscription)

---

## Category Configuration Changes

### No breaking changes to existing categories

All existing category files (cloudinary.json, aws.json, etc.) are **fully compatible**.

The only new addition to the type system:
- Sessions now support `agent: "openai"` (already in AgentName enum)

---

## Summary Table

| Component | Before | After | Status |
|-----------|--------|-------|--------|
| Local runner | Claude only | Claude + OpenAI | ✅ Ready |
| Environment auth | None | .env.local | ✅ Ready |
| Metrics storage | SQLite only | SQLite + Supabase | ✅ Ready |
| Sync mechanism | None | Automatic async | ✅ Ready |
| CI/CD pipeline | Manual only | GitHub Actions | ✅ Ready |
| Real-time UI | N/A | Partial (timestamps) | 🚧 In progress |
| Date filtering | No | To be added | 🚧 In progress |

---

## No Breaking Changes

✅ All existing:
- Category JSON files work as-is
- Session JSON files compatible
- SQLite schema unchanged
- Dashboard code still works
- Metrics getters in lib/metrics.ts still work

---

## Backward Compatibility

- Old sessions with `agent: "claude-code"` still work
- Old `runner: "cowork-subagent"` sessions still work
- Adding new agents doesn't break existing code
- Supabase sync is opt-in (fails gracefully if not configured)
