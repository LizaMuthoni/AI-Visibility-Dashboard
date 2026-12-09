"use client";

import { useState } from "react";

/** Shown across the top while an admin is viewing the app as a client (ADM-02). */
export default function ViewAsBanner({ brand }: { brand: string }) {
  const [busy, setBusy] = useState(false);
  async function exit() {
    setBusy(true);
    try {
      await fetch("/api/view-as/exit", { method: "POST" });
    } finally {
      window.location.href = "/admin/overview";
    }
  }
  return (
    <div className="flex items-center justify-center gap-3 bg-accent px-4 py-1.5 text-xs font-medium text-accent-ink">
      <span>Viewing as {brand}. Read-only: nothing you click here changes their data.</span>
      <button
        type="button"
        onClick={exit}
        disabled={busy}
        className="rounded border border-current px-2 py-0.5 hover:opacity-80 disabled:opacity-50"
      >
        Exit client view
      </button>
    </div>
  );
}
