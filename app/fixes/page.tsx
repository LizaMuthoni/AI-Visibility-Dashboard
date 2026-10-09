import PageHeader from "@/components/PageHeader";
import TagChip from "@/components/TagChip";
import EmptyState from "@/components/EmptyState";
import { getFixes } from "@/lib/queries";

export default async function FixesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category = "cloudinary" } = await searchParams;
  const fixes = await getFixes(category);

  return (
    <div className="p-8">
      <PageHeader
        title="Fix list"
        meta="A prioritized list of what to change to improve visibility, ranked by expected impact."
      />

      {fixes.length === 0 ? (
        <EmptyState
          title="Fix list not generated yet"
          message="Once enough sessions have been analyzed for recurring gaps, ranked fixes with concrete pages to model will show up here."
        />
      ) : (
        <div className="space-y-4">
          {fixes.map((f) => (
            <div key={f.id} className="rounded-lg border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-ink">
                    {f.rank}
                  </span>
                  <h2 className="text-base font-semibold text-ink">{f.title}</h2>
                </div>
                <div className="flex items-center gap-2">
                  {f.surface_tag && <TagChip tag={f.surface_tag} />}
                  {f.uplift_estimate && (
                    <span className="rounded-full border border-positive/30 bg-positive/10 px-2 py-0.5 text-[11px] font-medium text-positive">
                      {f.uplift_estimate}
                    </span>
                  )}
                </div>
              </div>

              <p className="mt-3 pl-10 text-sm leading-relaxed text-ink">{f.action}</p>

              {f.model_urls.length > 0 && (
                <div className="mt-3 pl-10">
                  <div className="text-xs font-medium uppercase tracking-wide text-muted">
                    Model these
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {f.model_urls.map((u, i) => (
                      <li key={i} className="text-xs">
                        <a
                          href={u.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="font-mono text-accent hover:underline"
                        >
                          {u.url}
                        </a>
                        {u.note && <span className="text-muted"> - {u.note}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {f.why && (
                <p className="mt-3 pl-10 text-xs leading-relaxed text-muted">
                  <span className="font-medium text-ink">Why it matters: </span>
                  {f.why}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
