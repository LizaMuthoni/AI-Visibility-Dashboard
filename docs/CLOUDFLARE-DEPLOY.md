# GEO Radarr: Deploying to Cloudflare Workers

This replaces the Vercel deployment. The app's data layer now reads from
Supabase at runtime (see `lib/metrics.ts` / `lib/queries.ts`) instead of the
local SQLite file, so it no longer needs a writable filesystem or native
Node modules in production - which is what makes Cloudflare Workers possible.

Hosting is done via [`@opennextjs/cloudflare`](https://opennext.js.org/cloudflare),
the community-maintained adapter that runs a standard Next.js app (SSR, API
routes, etc.) on Cloudflare Workers.

## What changed in the codebase for this

- `lib/metrics.ts` and `lib/queries.ts` now query Supabase (`@supabase/supabase-js`)
  instead of the local `better-sqlite3` database. `better-sqlite3` + `data/kordi.db`
  are still used locally by `npm run ingest` / `npm run aggregate` / `npm run db:init`,
  which then mirror everything to Supabase (`lib/syncRawData.ts`).
- The Supabase schema (`db/supabase-migration.sql`) gained `verticals`,
  `questions`, `domain_tags`, and `fixes` tables to mirror the full local
  schema - re-run the migration (it's idempotent) before deploying.
- `/api/refresh` (the Sidebar's "Refresh data" button) now detects when it's
  running without a local filesystem (`CLOUDFLARE_WORKER=true`) and falls
  back to firing the same GitHub Actions `repository_dispatch` workflow that
  `/api/trigger-refresh` already used for the Agents page Search button,
  instead of trying to ingest in-process.
- `next.config.mjs` no longer bundles `data/kordi.db` into the server output
  (not needed anymore) and calls `initOpenNextCloudflareForDev()` for local dev.

## One-time setup

### 1. Re-run the Supabase migration

The schema gained 4 new tables. In the Supabase SQL editor, re-run the full
contents of `db/supabase-migration.sql` (safe to re-run - everything uses
`IF NOT EXISTS` / `DROP POLICY IF EXISTS`).

### 2. Backfill the new tables into Supabase

The new `verticals`/`questions`/`domain_tags`/`fixes` tables only get
populated the next time each category is ingested. Re-run ingest for every
category you already have data for, so Supabase has everything the
dashboard now reads from it:

```bash
npm run ingest -- --category cloudinary
npm run aggregate -- --category cloudinary
# repeat for every category in categories/*.json
```

(Or re-run your existing GitHub Actions pipeline once for each category -
it already calls ingest + aggregate + the Supabase sync.)

### 3. Install the Cloudflare tooling (already added to this repo)

Already done in this repo: `@opennextjs/cloudflare` and `wrangler` are
devDependencies, `wrangler.jsonc` and `open-next.config.ts` exist at the
repo root. If you're setting this up fresh elsewhere:

```bash
npm install @opennextjs/cloudflare@latest
npm install --save-dev wrangler@latest
```

### 4. Log in to Cloudflare

```bash
npx wrangler login
```

This opens a browser to authorize the Wrangler CLI against your Cloudflare
account.

### 5. Set the production secrets/vars on Cloudflare

Everything currently in `.env.local` / set in Vercel's dashboard needs to be
set as a Cloudflare Worker secret (sensitive values) or var (non-sensitive).
Run one `wrangler secret put` per secret (it'll prompt for the value):

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put GH_DISPATCH_TOKEN
# Optional. The platform's chat, fix drafts and plugin answers run on Claude
# (ANTHROPIC_API_KEY above, model claude-opus-5-5; PLATFORM_CLAUDE_MODEL
# overrides it). PLATFORM_LLM_CLAUDE="none" moves every category back to
# OpenRouter; a comma list of category slugs (e.g. "appsflyer,canva") keeps
# only those on Claude. Unset or "all" means Claude for every category.
npx wrangler secret put PLATFORM_LLM_CLAUDE
# Only needed if you re-enable real OAuth for Slack:
npx wrangler secret put SLACK_CLIENT_ID
npx wrangler secret put SLACK_CLIENT_SECRET
# Only needed for the "Export to Google Sheets" command-center feature -
# create an OAuth 2.0 Client ID (type "Web application") in Google Cloud
# Console, add https://<your-domain>/api/integrations/google_sheets/callback
# as an authorized redirect URI, then:
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

Then add non-secret vars to `wrangler.jsonc` under a `"vars"` key (or via
`npx wrangler deploy --var KEY:value` for one-offs):

```jsonc
"vars": {
  "APP_URL": "https://your-worker-subdomain.workers.dev",
  "GH_REPO": "LizaMuthoni/AI-Visibility-Dashboard",
  "CLOUDFLARE_WORKER": "true"
}
```

`CLOUDFLARE_WORKER=true` is what tells `/api/refresh` to dispatch to GitHub
Actions instead of trying to ingest locally (see `lib/githubDispatch.ts`).

Once you've attached a custom domain (step 7), update `APP_URL` to that
instead of the `workers.dev` subdomain, since it's used to build the Slack
OAuth redirect URI.

### 6. Build and deploy

```bash
npm run deploy
```

This runs `opennextjs-cloudflare build` (which runs `next build` under the
hood, then adapts the output for Workers) followed by
`opennextjs-cloudflare deploy` (uploads and activates it). Wrangler will
print the `*.workers.dev` URL once it's live.

Use `npm run preview` first if you want to run the Workers build locally
before deploying (closer to production than `next dev`).

### 7. Point your domain at the Worker (optional)

In the Cloudflare dashboard: Workers & Pages -> your worker -> Settings ->
Domains & Routes -> Add a custom domain. Cloudflare handles the DNS/TLS for
a domain already on your Cloudflare account automatically.

### 8. Retire Vercel

Once the Cloudflare deployment is verified working end-to-end (dashboard
loads data, Context Manager chat works, Connect Tools / Refresh data work),
remove the project from Vercel and delete `vercel-build` references if you
want (`package.json`'s `vercel-build` script can stay - it's harmless, just
unused - or be removed).

## Known limitation

The Sidebar's "Refresh data" button and the Agents page "Search" button
both end up dispatching a GitHub Actions run (rather than running ingest
synchronously) once `CLOUDFLARE_WORKER=true` is set, since Cloudflare
Workers have no local filesystem or native-module support for
`better-sqlite3`. The workflow run takes a few minutes; the UI shows
"Refresh queued" instead of an immediate session count in that case.

## Redeploying after future changes

```bash
npm run deploy
```

Every push to `main` won't auto-deploy unless you also connect the GitHub
repo under Cloudflare's Workers & Pages "Git integration" (Settings ->
Builds & deployments), which gives you the same "deploy on merge" behavior
Vercel had.
