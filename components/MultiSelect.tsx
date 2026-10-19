"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";

export interface MultiSelectItem {
  id: string;
  name: string;
  count?: number;
  color?: string;
}

interface MultiSelectProps {
  label: string;
  items: MultiSelectItem[];
  selected: string[];
  onChange: (ids: string[]) => void;
}

/** Multi-select filter dropdown: search, a colour swatch + count per row,
 *  "Only" per row, and Select all / Clear all - matches the GEO Radar
 *  design system's GR.multiSelect. Starts with everything selected. */
export default function MultiSelect({ label, items, selected, onChange }: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const hostRef = useRef<HTMLDivElement>(null);
  const sel = new Set(selected);
  const allIds = items.map((i) => i.id);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (open && hostRef.current && !hostRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [open]);

  function toggle(id: string) {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  }

  const selectedNames = items.filter((i) => sel.has(i.id)).map((i) => i.name);
  const summary =
    selectedNames.length === items.length
      ? "All"
      : selectedNames.length === 0
      ? "None"
      : selectedNames.length === 1
      ? selectedNames[0]
      : `${selectedNames.length} selected`;
  const filtered = items.filter((i) => !query.trim() || i.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div ref={hostRef} className="relative inline-block" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-ink transition hover:border-accent"
      >
        <span className="text-muted">{label}</span>
        <b className="font-medium">{summary}</b>
        <ChevronDown className={`h-3.5 w-3.5 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 top-full z-20 mt-1 w-64 rounded-lg border border-border bg-popover shadow-xl"
        >
          <label className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${label.toLowerCase()}`}
              className="w-full bg-transparent text-xs text-ink outline-none placeholder-muted"
            />
          </label>
          <ul className="max-h-60 overflow-y-auto py-1">
            {filtered.map((it) => (
              <li key={it.id} className="flex items-center gap-2 px-3 py-1.5 hover:bg-bg">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-ink">
                  <input type="checkbox" checked={sel.has(it.id)} onChange={() => toggle(it.id)} className="shrink-0" />
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: it.color ?? "var(--k-border-2)" }} />
                  <span className="truncate">{it.name}</span>
                  {it.count != null && <em className="ml-auto shrink-0 text-[11px] not-italic text-muted">{it.count}</em>}
                </label>
                <button
                  type="button"
                  onClick={() => onChange([it.id])}
                  className="shrink-0 text-[11px] font-medium text-muted underline hover:text-accent"
                >
                  Only
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 border-t border-border px-3 py-2 text-[11px]">
            <button type="button" onClick={() => onChange([])} className="font-medium text-muted hover:text-ink">
              Clear all
            </button>
            <button type="button" onClick={() => onChange(allIds)} className="font-medium text-muted hover:text-ink">
              Select all
            </button>
            <span className="ml-auto text-muted">
              {sel.size} of {items.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
