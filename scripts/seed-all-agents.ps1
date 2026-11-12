$ErrorActionPreference = "Continue"
$agents = @("deepseek-v4-flash","gpt-5.4-nano","gpt-5.4-mini","gpt-5.6-luna","sonar","gpt-5.6-terra","claude-haiku-4.5","grok-4.3")
$categories = @{
  "canva" = "social-graphics-01"
  "aws" = "aws-moderation-tagging-01"
  "appsflyer" = "appsflyer-mobile-attribution-01"
  "asana" = "asana-project-management-01"
  "cloudinary" = "agentic-media-01"
  "docker" = "local-dev-containers-01"
  "clay" = "clay-data-enrichment-01"
  "groundcover" = "groundcover-cloud-observability-01"
  "transloadit" = "transloadit-upload-ux-01"
  "uploadcare" = "uploadcare-upload-ux-01"
}

foreach ($cat in $categories.Keys) {
  $qid = $categories[$cat]
  Write-Host "=== CATEGORY: $cat (question $qid) ==="
  foreach ($agent in $agents) {
    Write-Host "  -- agent: $agent --"
    npx tsx --env-file=.env.local runner/run-openai.ts --category $cat --agent $agent --questions $qid --phrasings a --concurrency 1
  }
  Write-Host "=== ingest + aggregate: $cat ==="
  npx tsx --env-file=.env.local scripts/ingest.ts --category $cat
  npx tsx --env-file=.env.local scripts/aggregate.ts --category $cat
}

Write-Host "ALL DONE"
