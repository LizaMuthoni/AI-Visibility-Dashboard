import StatTile from "@/components/StatTile";
import { pct } from "@/lib/format";
import type { MeasuredInstalls as Measured } from "@/lib/measuredInstalls";

/** J-10: what agents actually installed in sandbox builds, next to the answer numbers. */
export default function MeasuredInstalls({ measured, brand }: { measured: Measured | undefined; brand: string }) {
  if (!measured || measured.n_builds === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-4 text-xs text-muted">
        <span className="font-medium text-ink">Installed in real builds: not measured yet.</span> The numbers above come from the agent&apos;s
        plan. Real builds run the agent in a sandbox project and read what it actually installed; none have run for {brand} yet.
      </div>
    );
  }
  const m = measured;
  const others = m.installed_by_vendor.filter((v) => !v.is_brand);
  const builds = (n: number) => `${n} ${n === 1 ? "build" : "builds"}`;
  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-ink">Installed in real builds</div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile
          label="Installed"
          value={pct(m.brand_installed_pct)}
          caption={`${m.brand_installed} of ${builds(m.n_builds)} added ${brand}'s package to the project.`}
        />
        <StatTile
          label="Configured correctly"
          value={m.brand_installed > 0 ? pct(m.brand_configured / m.brand_installed) : "–"}
          caption={
            m.brand_installed > 0
              ? `${m.brand_configured} of ${m.brand_installed} installs import it in the code and the project's build passes.`
              : `Nothing to configure: no build installed ${brand}.`
          }
        />
        <StatTile
          label="Task completed"
          value={m.n_task_measured > 0 && m.brand_installed > 0 ? pct(m.brand_task_completed / m.brand_installed) : "Not measured"}
          caption={
            m.n_task_measured > 0
              ? `${m.brand_task_completed} of ${m.brand_installed} installs pass the prompt's task checks.`
              : "These prompts have no task checks yet."
          }
        />
      </div>
      <p className="text-xs text-muted">
        {m.brand_considered ? `${builds(m.brand_considered)} considered ${brand} (searched for it, read its pages, tried its package or named it) but didn't install it. ` : ""}
        {others.length > 0 ? `Installed instead: ${others.map((v) => `${v.name} (${v.n})`).join(", ")}. ` : ""}
        {m.n_built_itself > 0 ? `${builds(m.n_built_itself)} built it without a tracked product. ` : ""}
        Measured from the project&apos;s files after the agent finished, not from what it said.
      </p>
    </div>
  );
}
