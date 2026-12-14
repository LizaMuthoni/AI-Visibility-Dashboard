// Date range filter component for filtering metrics by date
"use client";

import { useSearchParams } from "next/navigation";
import { CalendarIcon, X, Search } from "lucide-react";
import { useState } from "react";

interface DateFilterProps {
  onDateChange?: (from: string, to: string) => void;
}

export function DateFilter({ onDateChange }: DateFilterProps) {
  const searchParams = useSearchParams();

  const fromDate = searchParams.get("from") || "";
  const toDate = searchParams.get("to") || "";
  const hasFilter = fromDate || toDate;

  const [localFromDate, setLocalFromDate] = useState(fromDate);
  const [localToDate, setLocalToDate] = useState(toDate);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);

  const handleFromChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalFromDate(e.target.value);
  };

  const handleToChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalToDate(e.target.value);
  };

  const handleSearch = () => {
    updateFilter(localFromDate, localToDate);
    triggerBackgroundRefresh();
  };

  /** Fire-and-forget: asks GitHub Actions to run fresh agent sessions for
   *  this category in the background (see .github/workflows/on-demand-refresh.yml)
   *  so results without an existing session still eventually populate. */
  const triggerBackgroundRefresh = () => {
    const category = searchParams.get("category");
    if (!category) return;
    setRefreshMsg(null);
    fetch("/api/trigger-refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category }),
    })
      .then((res) => res.json().catch(() => ({})))
      .then((json) => {
        if (json?.ok) {
          setRefreshMsg(json.alreadyRunning ? json.message : "Triggered a background agent run for this category - new sessions will appear within a few minutes.");
        }
      })
      .catch(() => {});
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      handleSearch();
    }
  };

  const updateFilter = (from: string, to: string) => {
    const params = new URLSearchParams(searchParams);
    
    if (from) params.set("from", from);
    else params.delete("from");
    
    if (to) params.set("to", to);
    else params.delete("to");

    const newUrl = `${window.location.pathname}?${params.toString()}`;
    // A full navigation, not router.push(): the RSC soft-navigation for this
    // route was consistently failing (500/aborted) on Cloudflare Workers,
    // leaving the table showing stale data while only this component's own
    // searchParams-derived text updated.
    window.location.href = newUrl;

    if (onDateChange) {
      onDateChange(from, to);
    }
  };

  const clearFilter = () => {
    setLocalFromDate("");
    setLocalToDate("");
    const params = new URLSearchParams(searchParams);
    params.delete("from");
    params.delete("to");
    window.location.href = `${window.location.pathname}?${params.toString()}`;
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center gap-2">
        <CalendarIcon className="h-4 w-4 text-accent" />
        <label className="text-sm font-medium text-ink">Date Range</label>
        {hasFilter && (
          <button
            onClick={clearFilter}
            className="ml-auto inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted hover:bg-bg hover:text-ink transition-colors"
          >
            <X className="h-3 w-3" />
            Clear
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="text-xs text-muted">From</label>
          <input
            type="datetime-local"
            value={localFromDate}
            onChange={handleFromChange}
            onKeyPress={handleKeyPress}
            className="mt-1 w-full rounded border border-border bg-bg px-3 py-2 text-sm text-ink placeholder-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            placeholder="Start date"
          />
        </div>

        <div>
          <label className="text-xs text-muted">To</label>
          <input
            type="datetime-local"
            value={localToDate}
            onChange={handleToChange}
            onKeyPress={handleKeyPress}
            className="mt-1 w-full rounded border border-border bg-bg px-3 py-2 text-sm text-ink placeholder-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            placeholder="End date"
          />
        </div>
      </div>

      <button
        onClick={handleSearch}
        className="flex items-center justify-center gap-2 rounded bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent/90 transition-colors"
      >
        <Search className="h-4 w-4" />
        Search
      </button>

      {hasFilter && (
        <div className="text-xs text-muted">
          Showing data {fromDate ? `from ${new Date(fromDate).toLocaleDateString()}` : "from the beginning"}
          {toDate ? ` through ${new Date(toDate).toLocaleDateString()}` : " to now"}
        </div>
      )}

      {refreshMsg && <div className="text-xs text-accent">{refreshMsg}</div>}
    </div>
  );
}
