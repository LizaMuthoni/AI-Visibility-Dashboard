# Docs and quick-start experiments

Each folder here is one experiment: the same developer tasks given to a coding agent with different versions of a brand's docs. The result says whether any version gets the agent to a correct plan measurably more often than the docs live today.

## Files

- `experiment.json`: the tasks, the checks each plan is scored on, the docs pages being replaced (`target_urls`), the fixed search results every session gets, and the docs versions (`variants`). `lib/experiments.ts` describes every field.
- `variants/`: the docs each version serves, as markdown. The `current` version serves a snapshot of today's docs (`variants/current-snapshot/`, saved from the site's `.md` pages), so the baseline can't change during a run. A `current` version without files fetches the live pages instead.

Docs versions other than `current` are test content written by us. They are only shown to the agent and are never published.

## Running one

Experiments ran through OpenRouter, which is retired, so there is no runner for new sessions at the moment. Reports can still be made from the sessions already in `data/experiments/<id>/`:

```bash
npx tsx scripts/experiment-report.ts --experiment cloudinary-node-quickstart
```

- **Runner:** writes sessions to `data/experiments/<id>/`, away from the dashboard's sessions, so experiments don't change the visibility metrics. Docs versions are assigned in random order within one run. Every version gets the same search results, and pages outside the docs are fetched once and shared.
- **Report:** scores the latest run, compares each version with `current`, and stores the report for the Experiments page (with Supabase configured). Add `--exposed-only` to score only sessions where the agent opened the docs, or `--all-runs` to pool runs.

## Reading the result

- **Better or Worse:** the difference in tasks fully solved clears both a 5-point minimum and the sampling noise for that many sessions (the same test as per-fix retests). Because docs versions are randomised within one run, under otherwise identical conditions, a difference this size can be put down to the docs.
- **No clear difference:** the gap is within the noise. Run more repeats before concluding anything.
- **Scores only measure the written plan.** Nothing is installed or run, so a "solved" task means the plan had the right package, setup and calls, not that the code worked.

## Adding an experiment

Write the checks before the docs versions. Then make sure each version actually contains what its checks look for, otherwise a version can't pass however good the agent is. `lib/experiments.test.ts` does this for the Cloudinary experiment.
