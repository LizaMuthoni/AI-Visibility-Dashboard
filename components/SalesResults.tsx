"use client";

import { useEffect, useState, type FormEvent } from "react";
import { pct } from "@/lib/format";
import type { SalesResult } from "@/lib/salesResults";

const endpoint = "/api/admin/sales-results";
const button = "rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-bg disabled:opacity-50";
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", {day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});

export default function SalesResults() {
  const [rows, setRows] = useState<SalesResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    fetch(endpoint, {cache:"no-store"}).then(r=>r.json()).then(data=>{
      if (!live) return;
      if (!Array.isArray(data.results)) throw new Error();
      setRows(data.results);
    }).catch(()=>{ if (live) setError("Retests are unavailable. Reload to verify sharing permissions."); });
    return () => { live = false; };
  }, []);

  async function act(row: SalesResult, action: "approve" | "revoke" | "export", form?: FormData) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(endpoint, {
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:row.id, revision:row.revision, action, approvedBy:form?.get("approver"),
          approvedOn:form?.get("date"), confirmed:form?.has("confirmed")}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Reload the result and try again.");
      if (action === "export" && data.quote) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([data.quote + "\n"],{type:"text/plain;charset=utf-8"}));
        link.download = row.category + "-retest-" + row.id + ".txt";
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      } else {
        setRows(data.results);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check sharing permission.");
    } finally { setBusy(false); }
  }
  function record(e: FormEvent<HTMLFormElement>, row: SalesResult) {
    e.preventDefault();
    void act(row, "approve", new FormData(e.currentTarget));
  }
  return (
    <section className="mb-7">
      <h2 className="text-lg font-semibold">Measured results</h2>
      <p className="mt-1 text-sm text-muted">Share of builds that named the client before and after a fix. Only quotes approved by the client can be exported.</p>
      {error && <p role="alert" className="mt-3 text-sm text-negative-ink">{error}</p>}
      {!rows && !error && <p className="mt-3 text-sm text-muted">Checking retests…</p>}
      {rows?.length === 0 && <p className="mt-3 text-sm text-muted">No completed retests with both measurements yet.</p>}
      {rows?.map(r=>(
        <article key={r.revision} className="mt-3 rounded-xl border border-border bg-surface p-4">
          <h3 className="font-semibold">{r.brand}</h3>
          <p className="mt-1 text-sm">{r.title}</p>
          <p className="my-3 text-sm tabular-nums">
            <strong>{pct(r.before)}</strong> on {date(r.from)} → <strong>{pct(r.after)}</strong> on {date(r.to)}
          </p>
          {r.blocked ? <p className="text-sm text-muted">Internal review only. {r.blocked}</p> : r.approval ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-positive-ink">Approved by {r.approval.approvedBy} on {date(r.approval.approvedOn)}</span>
              <button type="button" className={button} disabled={busy} onClick={()=>act(r,"export")}>Export quote</button>
              <button type="button" className={button} disabled={busy} onClick={()=>act(r,"revoke")}>Revoke sharing</button>
            </div>
          ) : (
            <details>
              <summary className="cursor-pointer text-sm text-muted">Private · Record client approval</summary>
              <form className="mt-3 flex flex-wrap items-end gap-3 text-sm" onSubmit={e=>record(e,r)}>
                <label>Client approver<input name="approver" required maxLength={100} className="mt-1 block rounded border border-border bg-bg p-2" /></label>
                <label>Approval date (UTC)<input name="date" type="date" required min={new Date(r.to).toISOString().slice(0,10)}
                  max={new Date().toISOString().slice(0,10)} className="mt-1 block rounded border border-border bg-bg p-2" /></label>
                <label className="w-full"><input type="checkbox" required name="confirmed" /> I have the client’s permission to share these figures and dates publicly.</label>
                <button type="submit" className={button} disabled={busy}>Record approval</button>
              </form>
            </details>
          )}
        </article>
      ))}
      <h2 className="mt-6 text-lg font-semibold">Study summaries</h2>
      <p className="text-sm text-muted">For internal use. These figures describe the current study.</p>
    </section>
  );
}
