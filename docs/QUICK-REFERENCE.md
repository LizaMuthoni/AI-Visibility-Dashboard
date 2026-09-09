# Quick Command Reference

## Local Testing

### Initialize database
```bash
npm run db:init
```

### Run Claude agent on one question (test)
```bash
ANTHROPIC_API_KEY=your_key npx tsx runner/run.ts \
  --category cloudinary \
  --questions image-api-01 \
  --phrasings a \
  --concurrency 1
```

### Run OpenAI agent on same question
```bash
OPENAI_API_KEY=your_key npx tsx runner/run-openai.ts \
  --category cloudinary \
  --questions image-api-01 \
  --phrasings a \
  --concurrency 1
```

### Run Claude agent on full category
```bash
ANTHROPIC_API_KEY=your_key npx tsx runner/run.ts \
  --category cloudinary \
  --concurrency 4 \
  --model claude-sonnet-4-5
```

### Ingest sessions
```bash
npm run ingest -- --category cloudinary
```

### Compute metrics (syncs to Supabase if configured)
```bash
npm run aggregate -- --category cloudinary
```

### Run dashboard locally
```bash
npm run dev
# Visit http://localhost:3000
```

### Check database (SQLite)
```bash
sqlite3 data/kordi.db "SELECT COUNT(*) FROM sessions WHERE category='cloudinary';"
```

### Check database (Supabase)
```
Open Supabase SQL Editor and run:
SELECT category, key, computed_at FROM metrics_cache WHERE category='cloudinary' ORDER BY computed_at DESC;
```

## Full Pipeline (Local)

Run everything in sequence:

```bash
npm run db:init

# Claude
ANTHROPIC_API_KEY=your_key npx tsx runner/run.ts --category cloudinary --concurrency 4

# OpenAI
OPENAI_API_KEY=your_key npx tsx runner/run-openai.ts --category cloudinary --concurrency 4

# Ingest & aggregate
npm run ingest -- --category cloudinary
npm run aggregate -- --category cloudinary

# View results
npm run dev
```

## GitHub Actions

- Open: `https://github.com/YOUR_ORG/aligned-visibility/actions`
- Click "Run Agent Analysis"
- Fill form and click "Run workflow"
- Monitor logs
- Download artifacts when done

## Troubleshooting

### Check API key is set
```bash
echo $ANTHROPIC_API_KEY
echo $OPENAI_API_KEY
echo $SUPABASE_URL
```

### View recent sessions
```bash
ls -la data/sessions/cloudinary/ | tail -5
```

### Check aggregate output
```bash
npm run aggregate -- --category cloudinary 2>&1 | grep -i supabase
```

### Inspect session JSON
```bash
cat data/sessions/cloudinary/cloudinary-image-api-01-a-12345678.json | jq '.vendors'
```

### View metrics in local database
```bash
npm run dev
# Navigate to Overview page
```

### View metrics in Supabase
```
Supabase Dashboard → SQL Editor:
SELECT value_json FROM metrics_cache WHERE category='cloudinary' AND key='overview';
```

## Environment Setup

### .env.local format
```
ANTHROPIC_API_KEY=sk-...
OPENAI_API_KEY=sk-...
SUPABASE_URL=https://....supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

### GitHub Secrets (Settings → Secrets)
```
ANTHROPIC_API_KEY
OPENAI_API_KEY
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
```

## Common Issues & Fixes

### "No API key found"
```bash
# Check .env.local exists
cat .env.local

# Or set inline
ANTHROPIC_API_KEY=sk-... npm run ...
```

### "Supabase not configured"
- Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are in .env.local
- Verify SQL migration was run in Supabase SQL Editor
- Check RLS policies are enabled

### "Session validation failed"
- Verify session JSON matches `docs/session-schema.json`
- Check runner didn't crash midway

### "Database locked"
- Close any other connections to kordi.db
- Delete data/kordi.db and re-run `npm run db:init`

## File Locations

```
Config files:
  .env.local                      Your secrets (gitignored)
  package.json                    Dependencies and scripts

Runners:
  runner/run.ts                   Claude agent
  runner/run-openai.ts            OpenAI agent

Scripts:
  scripts/ingest.ts               Load sessions into DB
  scripts/aggregate.ts            Compute metrics, sync to Supabase

Database:
  data/kordi.db                   Local SQLite (git-tracked version)
  data/sessions/*/                Generated session JSON files

Supabase:
  db/supabase-migration.sql       Schema to run in Supabase SQL Editor

CI/CD:
  .github/workflows/run-analysis.yml    GitHub Actions workflow

Docs:
  docs/SETUP-GUIDE.md             Step-by-step setup
  docs/INTEGRATION-SUMMARY.md     What was implemented
  docs/QUICK-REFERENCE.md         This file
```
