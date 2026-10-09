# GEO Radarr: Setup & Deployment Guide

This document outlines the steps to complete the Supabase + GitHub Actions integration.

## Step 1: Set up Supabase Database

1. Go to your Supabase project dashboard
2. Open the SQL editor
3. Copy and paste the contents of `db/supabase-migration.sql`
4. Run the SQL query to create the `metrics_cache` table with RLS policies

## Step 2: Add GitHub Secrets

In your GitHub repository settings (`Settings → Secrets and variables → Actions`), add:

```
ANTHROPIC_API_KEY
OPENAI_API_KEY
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
```

Use the values you got during Supabase setup.

## Step 3: Test Locally (Before GitHub Actions)

### 3a. Install dependencies

```bash
npm install
```

### 3b. Initialize the database

```bash
npm run db:init
```

### 3c. Run Claude agent on Cloudinary (test category)

```bash
ANTHROPIC_API_KEY=your_key_here npx tsx runner/run.ts \
  --category cloudinary \
  --questions image-api-01 \
  --phrasings a \
  --concurrency 1 \
  --model claude-sonnet-4-5
```

### 3d. Run OpenAI agent on same question

```bash
OPENAI_API_KEY=your_key_here npx tsx runner/run-openai.ts \
  --category cloudinary \
  --questions image-api-01 \
  --phrasings a \
  --concurrency 1 \
  --model gpt-4-turbo
```

### 3e. Ingest and aggregate

```bash
npm run ingest -- --category cloudinary
npm run aggregate -- --category cloudinary
```

This will:
- Load sessions into `data/kordi.db`
- Compute metrics
- Sync metrics to Supabase (if credentials are set)

### 3f. Verify results

- Check `data/sessions/cloudinary/` for generated session JSON files
- Check console output for Supabase sync confirmations (or warnings if not configured)
- Run dashboard to view results: `npm run dev` then visit http://localhost:3000

## Step 4: Run via GitHub Actions

Once local testing passes:

1. Go to your repository's `Actions` tab
2. Click "Run Agent Analysis" workflow
3. Fill in the form:
   - **Category**: `cloudinary` (or another category)
   - **Runner**: `both` (to run Claude + OpenAI)
   - **Questions** (optional): Leave empty to run all questions for the category
   - **Phrasings** (default): `a,b,c`
4. Click "Run workflow"

The workflow will:
- Run both Claude and OpenAI runners (if you selected "both")
- Ingest all sessions into a fresh database
- Compute and sync metrics to Supabase
- Upload session files and database as artifacts (for inspection)

## Step 5: Monitor & Debug

- Check GitHub Actions logs for any failures
- Download artifacts to inspect raw session files
- Monitor Supabase dashboard to see metrics appear in `metrics_cache` table
- Cross-check metrics between local database and Supabase

## Next Steps After Testing

### Optional: Schedule Automatic Runs

To run agents on a schedule (e.g., nightly), create a new workflow file `.github/workflows/scheduled-analysis.yml`:

```yaml
name: Scheduled Agent Analysis
on:
  schedule:
    - cron: '0 2 * * *'  # Daily at 2 AM UTC

jobs:
  run_analysis:
    uses: ./.github/workflows/run-analysis.yml@main
    with:
      category: cloudinary
      runner: both
      phrasings: a,b,c
    secrets: inherit
```

### Deploy the Dashboard to Cloudflare Workers

The dashboard is hosted on Cloudflare Workers (not Vercel) - see
`docs/CLOUDFLARE-DEPLOY.md` for the full step-by-step (Supabase migration
re-run, `wrangler` setup, secrets, `npm run deploy`).

Once deployed, the dashboard will always show the latest metrics from Supabase.

### Optional: Add More Categories & Agents

- Add more `.json` files to `categories/` directory
- Run analysis for each category
- Extend runners to support additional agents (Cursor, Copilot, etc.)

## Troubleshooting

### "No category found" error
- Verify the category JSON file exists in `categories/<slug>.json`
- Check file format matches schema in `docs/session-schema.json`

### "Failed to sync metric to Supabase"
- Verify `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are correct
- Check Supabase project is accessible (not suspended)
- Confirm `metrics_cache` table exists and has RLS policies

### OpenAI runner produces empty results
- Verify `OPENAI_API_KEY` is valid and has credits
- Check OpenAI account isn't rate-limited
- Review runner logs for tool calling issues

### GitHub Actions workflow times out
- Reduce concurrency: `--concurrency 1`
- Run fewer questions/phrasings
- Check if API rate limits are being hit

## File Structure Reference

```
├── .env.local                     # Local secrets (gitignored)
├── .github/workflows/
│   └── run-analysis.yml          # GitHub Actions workflow
├── categories/
│   ├── cloudinary.json           # Cloudinary category config
│   └── ...                        # Other category configs
├── data/
│   ├── kordi.db                  # SQLite database (local)
│   └── sessions/                 # Generated session files
├── db/
│   ├── schema.sql                # SQLite schema
│   └── supabase-migration.sql   # Supabase schema
├── lib/
│   ├── supabase.ts               # Supabase client
│   └── ...
├── runner/
│   ├── run.ts                    # Claude agent runner
│   └── run-openai.ts             # OpenAI agent runner
└── scripts/
    ├── ingest.ts                 # Load sessions into DB
    └── aggregate.ts              # Compute metrics & sync to Supabase
```

## Support

For issues:
1. Check runner logs for specific error messages
2. Verify all environment variables are set
3. Confirm database connectivity (local + Supabase)
4. Review GitHub Actions logs for workflow-level errors
