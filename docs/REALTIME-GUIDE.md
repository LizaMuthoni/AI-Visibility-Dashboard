# Real-Time Data & Date Filtering Guide

This guide explains how the new real-time data updates and date filtering features work.

## 🔄 How Real-Time Updates Work

### Architecture

```
Claude/OpenAI Agent
    ↓ (runs via GitHub Actions or local runner)
SQLite (local)
    ↓ (data written)
Aggregate Script
    ├→ Compute Metrics (local)
    └→ Sync to Supabase
    ↓ (async sync)
Supabase PostgreSQL
    ↓ (triggers real-time events)
Dashboard Browser
    ↓ (subscribes to changes)
Live Updates (WebSocket)
```

### Flow When You Run Claude Agent

1. **Agent runs** (Claude agent researches questions)
2. **Sessions generated** → `data/sessions/<category>/<id>.json`
3. **Ingest runs** → Sessions loaded into SQLite
4. **Aggregate runs** → Metrics computed + synced to Supabase
5. **Dashboard receives event** → RealtimeMetricsListener picks up change
6. **UI updates** → You see new data live (no page refresh needed)

### Timeline Example

```
2:34:12 PM - Click "Run Agent Analysis" in GitHub Actions
2:34:45 PM - Agent starts running (Claude model)
2:35:30 PM - Agent finishes, sessions written to disk
2:35:35 PM - npm run ingest completes
2:35:40 PM - npm run aggregate starts computing metrics
2:35:42 PM - Metrics synced to Supabase ← Dashboard shows "Live • Last update: 2:35:42 PM"
2:35:45 PM - Dashboard auto-updates with new data (WebSocket event)
```

---

## 📅 Date Filtering Features

### Date Filter UI

Found in the **Agents** page:

1. Click the date filter section (calendar icon)
2. Enter "From" date (earliest data to show)
3. Enter "To" date (latest data to show)
4. Results update immediately
5. URL updates with filter params: `?from=2026-09-09T00:00&to=2026-09-09T23:59`

### Date Filter Formats

- **From**: `2026-09-09 14:30` (shows data from this time onward)
- **To**: `2026-09-09 16:45` (shows data up to this time)
- Leave empty to show all data from beginning/to now

### Use Cases

**Today's runs only:**
- From: Today 00:00
- To: Today 23:59

**Last 24 hours:**
- From: Yesterday 14:30
- To: Today 14:30

**Single session time:**
- From: 2026-09-09 14:35
- To: 2026-09-09 14:36

---

## 🔌 Real-Time Connection Indicator

### Status Messages

| Status | Meaning | What to Do |
|--------|---------|-----------|
| 🟢 **Live** | Connected to Supabase | Data will update live |
| 🔴 **Offline** | Not connected | Check network/Supabase status |
| ⏳ **Initializing** | Starting connection | Wait a moment |
| 🚫 **Supabase not configured** | Missing env vars | Add `NEXT_PUBLIC_SUPABASE_*` to `.env` |

### Testing the Connection

1. Open Agents page → look for status indicator (top right of agent info)
2. Check browser console for logs (F12)
3. Open Dashboard → run `npm run dev` locally
4. Run Claude agent → watch metrics sync in real-time

---

## 🚀 Triggering Live Updates

### Method 1: GitHub Actions (Full Pipeline)

1. Go to Actions → "Run Agent Analysis"
2. Fill in form
3. Click "Run workflow"
4. Dashboard will show new data appearing in real-time
5. Watch the "Live" indicator update with each metric sync

### Method 2: Local Runner (Quick Test)

```bash
# Terminal 1: Run agent
ANTHROPIC_API_KEY=sk-... npx tsx runner/run.ts --category cloudinary --concurrency 1

# Terminal 2: Ingest & aggregate (auto-syncs to Supabase)
npm run ingest -- --category cloudinary
npm run aggregate -- --category cloudinary

# Terminal 3: Watch dashboard
npm run dev
# Open http://localhost:3000/agents
# Watch real-time indicator update
```

---

## 📊 Data Freshness

### Timestamps in Dashboard

- **"Last update: 2:35:42 PM"** → When metrics were last synced to Supabase
- **Session "Asked At"** column → When the agent actually ran that question
- **"Computed at" in metrics** → When metrics_cache was last updated

### Refresh Behavior

✅ **Automatic** (no action needed):
- Real-time updates via WebSocket
- New sessions appear when aggregate completes
- Status indicator updates immediately

❌ **Not automatic** (would need page refresh):
- Agent counts (AGENT_REGISTRY updated only at build time)
- Category list (requires restart)

---

## 🔍 Verifying Real-Time is Working

### Browser DevTools Console

Open F12 → Console tab, look for:

```
📡 Real-time updates enabled for category: cloudinary
[subscription] Channel: metrics-cloudinary | Status: SUBSCRIBED
```

### Supabase Dashboard

1. Go to Supabase SQL Editor
2. Watch this query as metrics sync:
```sql
SELECT category, key, computed_at, value_json 
FROM metrics_cache 
WHERE category='cloudinary' 
ORDER BY computed_at DESC 
LIMIT 1;
```
3. Should update with new `computed_at` timestamp when agent runs

### Network Tab (DevTools)

1. Open F12 → Network tab
2. Filter for "WebSocket"
3. Should see connection to Supabase realtime service
4. When metrics sync, you'll see message events

---

## 🐛 Troubleshooting Real-Time

### Problem: "Supabase not configured"

**Solution:**
1. Check `.env` file has `NEXT_PUBLIC_SUPABASE_*` variables
2. Verify values match your Supabase project
3. Restart dev server: `npm run dev`

### Problem: "Connection error" or "Timed out"

**Solution:**
1. Check your internet connection
2. Verify Supabase project is active (not suspended)
3. Check Supabase dashboard for any system alerts
4. Try refreshing page

### Problem: Metrics don't appear after running agent

**Solution:**
1. Verify `npm run aggregate` completed successfully
2. Check Supabase for the new metrics row:
```sql
SELECT * FROM metrics_cache WHERE category='cloudinary' ORDER BY computed_at DESC LIMIT 5;
```
3. If row exists, but dashboard doesn't show it, try:
   - Page refresh (F5)
   - Check browser console for errors
   - Clear browser cache

### Problem: Real-time indicator shows "Live" but data isn't updating

**Solution:**
1. Check if new metrics are actually being written to Supabase
2. Verify RLS policies allow public READ access
3. Try refreshing the dashboard page
4. Check Supabase real-time logs for errors

---

## 📋 Requirements for Real-Time to Work

✅ **Required:**
- `.env` file with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Supabase project with `metrics_cache` table
- RLS policy allowing public READ
- Supabase real-time enabled for the table

✅ **Helpful:**
- Stable internet connection
- Browser with WebSocket support (all modern browsers)
- JavaScript enabled
- No corporate firewall blocking WebSocket connections

---

## 🎯 Complete End-to-End Example

### Step 1: Verify Setup
```bash
# Check .env has public Supabase keys
cat .env

# Check .env.local has secrets (not in git)
cat .env.local | grep SUPABASE_SERVICE_ROLE_KEY
```

### Step 2: Start Dashboard
```bash
npm run dev
# Open http://localhost:3000
# Navigate to Agents page
# Look for "Live • Last update: XX" indicator
```

### Step 3: Run Agent
```bash
ANTHROPIC_API_KEY=sk-... npx tsx runner/run.ts --category cloudinary --questions image-api-01 --phrasings a --concurrency 1
```

### Step 4: Ingest & Aggregate
```bash
npm run ingest -- --category cloudinary
npm run aggregate -- --category cloudinary
```

### Step 5: Watch Dashboard
- New sessions appear in table
- "Last update" time changes
- "Live" indicator pulses green
- Metrics update without page refresh

### Step 6: Test Date Filter
- In dashboard, set From: today
- To: today
- Should show only today's sessions
- Filter persists in URL

---

## 📱 Mobile & Remote Access

### Local Testing Only
```bash
npm run dev
# Access at http://localhost:3000
# Only works on this machine
```

### Remote Access (Vercel Deploy)

1. Push code to GitHub
2. Deploy to Vercel
3. Add environment variables to Vercel:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Access via `https://your-app.vercel.app`
5. Real-time works from anywhere

---

## 💡 Pro Tips

**Tip 1:** Watch real-time updates while agent is running
```bash
# One terminal
npm run dev

# Another terminal  
ANTHROPIC_API_KEY=sk-... npx tsx runner/run.ts --category cloudinary
npm run ingest -- --category cloudinary
npm run aggregate -- --category cloudinary

# Watch dashboard update as each metric syncs
```

**Tip 2:** Use date filter to compare different runs
1. Run agent on Sept 9 → Filter Sept 9 only → See results
2. Run agent on Sept 10 → Filter Sept 10 only → Compare

**Tip 3:** Monitor Supabase metrics
Open Supabase dashboard while agent runs to see:
- Rows being inserted into `metrics_cache`
- Storage used
- Real-time connection count

**Tip 4:** Check agent success without dashboard
```bash
# After aggregate completes, verify sync:
sqlite3 data/kordi.db "SELECT COUNT(*) FROM sessions WHERE category='cloudinary';"
# Then check Supabase:
# Supabase SQL: SELECT COUNT(DISTINCT category) FROM metrics_cache WHERE category='cloudinary';
```

---

## Next Steps

1. ✅ Ensure `.env` has public Supabase variables
2. ✅ Run `npm run dev` and verify "Live" indicator
3. ✅ Run Claude agent locally with output visible
4. ✅ Watch metrics sync in real-time
5. ✅ Test date filtering with different ranges
6. 🚀 Deploy to Vercel for remote access
