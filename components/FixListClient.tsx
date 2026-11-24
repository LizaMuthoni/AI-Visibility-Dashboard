"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import FixListRow, { STATUS_LABELS } from "./FixListRow";
import FixDetailPanel, { FIX_DETAIL_TABS, type FixDetailTab } from "./FixDetailPanel";
import SidePanel from "./SidePanel";
import MultiSelect from "./MultiSelect";
import RescueButton from "./RescueButton";
import { TAG_LABELS } from "./TagChip";
import { PLACEMENT_DESCRIPTIONS, PLACEMENT_LABELS } from "@/lib/fixPlacement";
import type { FixRow } from "@/lib/queries";
import type { FixChartData } from "./FixImpactChart";

interface FixListClientProps {
  fixes: FixRow[];
  brand: string;
  category: string;
  charts: Record<number, FixChartData | null>;
  verticalLabels: Record<number, string | null>;
  /** Signed-out sample viewers: no drafting, tracking or escalation. */
  readOnly?: boolean;
  canOverrideConfidence?: boolean;
}

const READ_ONLY_TABS: FixDetailTab[] = ["todo", "sources", "prompt"];

export default function FixListClient({ fixes: initialFixes, brand, category, charts, verticalLabels, readOnly = false, canOverrideConfidence = false }: FixListClientProps) {
  const visibleTabs = readOnly ? FIX_DETAIL_TABS.filter((t) => READ_ONLY_TABS.includes(t.key)) : FIX_DETAIL_TABS;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [fixes, setFixes] = useState(initialFixes);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string[]>(["open", "in_progress", "done", "ignored"]);
  const types = useMemo(() => [...new Set(fixes.map((f) => f.surface_tag).filter(Boolean) as string[])], [fixes]);
  const [typeFilter, setTypeFilter] = useState<string[]>(types);
  const [openFixId, setOpenFixId] = useState<number | null>(null);
  const [tab, setTab] = useState<FixDetailTab>("todo");

  // Makes a specific fix (and tab) addressable via URL - so a "return to
  // this fix" link from the AgentSq Plugin setup flow (or anywhere else)
  // can bring someone straight back to it instead of the bare fix list.
  // Keyed by the stable fix id (legacy links with the title still resolve),
  // not the regenerating BIGSERIAL row id.
  useEffect(() => {
    const fixParam = searchParams.get("fix");
    if (!fixParam) return;
    const match = fixes.find((f) => f.fix_id === fixParam || f.title === fixParam);
    if (!match) return;
    setOpenFixId(match.id);
    const tabParam = searchParams.get("tab") as FixDetailTab | null;
    if (tabParam && visibleTabs.some((t) => t.key === tabParam)) setTab(tabParam);
    // Only run once per fixes load - the URL is just an entry point, not a
    // two-way binding, so closing the panel shouldn't fight the param.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixes]);

  function openFixInUrl(fixId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("fix", fixId);
    router.replace(`?${params.toString()}`, { scroll: false });
  }

  const statusItems = (["open", "in_progress", "done", "ignored"] as const).map((s) => ({ id: s, name: STATUS_LABELS[s] }));
  const typeItems = types.map((t) => ({ id: t, name: TAG_LABELS[t] ?? t }));

  const filtered = fixes.filter((f) => {
    if (!statusFilter.includes(f.status)) return false;
    if (f.surface_tag && typeFilter.length > 0 && !typeFilter.includes(f.surface_tag)) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      if (!f.title.toLowerCase().includes(q) && !f.action.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  // On-site and off-site fixes need different people and tools (editing
  // your own pages vs. publishing or requesting changes elsewhere), so the
  // list is split by placement; rank order is kept within each section.
  const sections = [
    ...(["on_site", "off_site"] as const).map((p) => ({
      key: p,
      label: PLACEMENT_LABELS[p],
      description: PLACEMENT_DESCRIPTIONS[p] as string | null,
      fixes: filtered.filter((f) => f.placement === p),
    })),
    { key: "unplaced", label: "Not yet classified", description: null, fixes: filtered.filter((f) => !f.placement) },
  ].filter((s) => s.fixes.length > 0);

  const openFix = fixes.find((f) => f.id === openFixId) ?? null;

  function handleStatusChange(id: number, status: FixRow["status"]) {
    setFixes((prev) => prev.map((f) => (f.id === id ? { ...f, status } : f)));
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search fixes"
            className="w-full bg-transparent text-xs text-ink outline-none placeholder-muted"
          />
        </label>
        <MultiSelect label="Status" items={statusItems} selected={statusFilter} onChange={setStatusFilter} />
        {typeItems.length > 0 && (
          <MultiSelect label="Types" items={typeItems} selected={typeFilter} onChange={setTypeFilter} />
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          <p className="px-4 py-6 text-center text-sm text-muted">No fixes match these filters.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.key}>
              <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="text-sm font-semibold text-label">{section.label}</h2>
                <span className="text-xs text-caption">
                  {section.fixes.length} fix{section.fixes.length === 1 ? "" : "es"}
                </span>
                {section.description && <p className="w-full text-xs text-muted">{section.description}</p>}
              </div>
              <div className="overflow-hidden rounded-lg border border-border bg-surface">
                {section.fixes.map((f) => (
                  <FixListRow
                    key={f.id}
                    fix={f}
                    verticalLabel={verticalLabels[f.id] ?? null}
                    onOpen={() => {
                      setOpenFixId(f.id);
                      setTab("todo");
                      openFixInUrl(f.fix_id);
                    }}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {!readOnly && <RescueButton category={category} fixTitle={openFix?.title} />}

      <SidePanel
        open={!!openFix}
        onClose={() => setOpenFixId(null)}
        label={openFix?.title ?? "Fix detail"}
        tabs={visibleTabs}
        activeTab={tab}
        onTabChange={(k) => setTab(k as FixDetailTab)}
        width="wide"
      >
        {openFix && (
          <FixDetailPanel
            key={openFix.id}
            fix={openFix}
            brand={brand}
            category={category}
            chart={charts[openFix.id] ?? null}
            tab={tab}
            readOnly={readOnly}
            canOverrideConfidence={canOverrideConfidence}
            onStatusChange={(status) => handleStatusChange(openFix.id, status)}
          />
        )}
      </SidePanel>
    </div>
  );
}
