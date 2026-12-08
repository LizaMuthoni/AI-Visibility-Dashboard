"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import SiteFooter from "@/components/SiteFooter";
import { SAMPLE_REPORT_MARK } from "@/lib/accessRequests";

// The app's own Request access form. Posts to /api/public/access-request, which
// stores the request (Admin > Access requests) and emails the team; accounts
// are still issued by the team. "Get a sample report" on the website links
// here with ?want=sample-report, which ticks the sample report box.

type Field = "full_name" | "email" | "company" | "website" | "note";

const FIELDS: { name: Field; label: string; type?: string; autoComplete?: string; placeholder: string; required?: boolean }[] = [
  { name: "full_name", label: "Full name", autoComplete: "name", placeholder: "Dana Levi", required: true },
  { name: "email", label: "Work email", type: "email", autoComplete: "email", placeholder: "dana@company.com", required: true },
  { name: "company", label: "Company", autoComplete: "organization", placeholder: "Acme Cloud", required: true },
  { name: "website", label: "Website", autoComplete: "url", placeholder: "acme.com" },
];

const EMPTY: Record<Field, string> = { full_name: "", email: "", company: "", website: "", note: "" };

export default function RequestAccessPage() {
  const [values, setValues] = useState(EMPTY);
  const [trap, setTrap] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sampleReport, setSampleReport] = useState(false);
  const [wantsSample, setWantsSample] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("want") === "sample-report") {
      setSampleReport(true);
      setWantsSample(true);
    }
  }, []);

  const set = (name: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues((v) => ({ ...v, [name]: e.target.value }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setLoading(true);
    try {
      const res = await fetch("/api/public/access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The API has no sample report field, so the choice travels at the start of the note.
        body: JSON.stringify({
          ...values,
          note: sampleReport ? `${SAMPLE_REPORT_MARK}${values.note.trim() ? `\n\n${values.note}` : ""}` : values.note,
          trap,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Something went wrong. Please try again.");
        setFieldErrors(json?.fields ?? {});
        return;
      }
      setSentTo(values.email.trim());
    } catch {
      setError("Couldn't send your request. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  const ready = values.full_name.trim() && values.email.trim() && values.company.trim();

  return (
    <main className="site-theme">
      <div className="mx-auto flex max-w-xl flex-col px-6 py-16 md:py-24">
        <span className="site-tag self-start">{wantsSample ? "Get a sample report" : "Request access"}</span>
        <h1 className="mt-6 text-4xl font-extrabold leading-[1.05] tracking-[-0.03em] text-label md:text-5xl">
          {wantsSample ? (
            <>
              Get your <span className="site-hl">sample report</span>
            </>
          ) : (
            <>
              Request access to <span className="site-hl">AgentSq</span>
            </>
          )}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted">
          Tell us who you are and what you sell. A person reads every request and replies within 3 working days; once
          your workspace is set up, we send the details you sign in with.
        </p>

        {sentTo ? (
          <div className="site-card mt-8 w-full p-6 md:p-8" role="status">
            <CheckCircle2 size={28} className="text-ink" />
            <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-label">Request sent</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              We will reply to <span className="font-semibold text-ink">{sentTo}</span> with next steps.
            </p>
            <Link href="/" className="site-btn site-btn-primary mt-6 w-full">
              Back to home
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="site-card mt-8 w-full space-y-5 p-6 md:p-8">
            {FIELDS.map((f) => (
              <div key={f.name}>
                <label htmlFor={f.name} className="site-mono mb-2 block text-[11px] text-caption">
                  {f.label}
                  {f.required && " *"}
                </label>
                <input
                  id={f.name}
                  name={f.name}
                  type={f.type ?? "text"}
                  autoComplete={f.autoComplete}
                  placeholder={f.placeholder}
                  value={values[f.name]}
                  onChange={set(f.name)}
                  aria-invalid={!!fieldErrors[f.name]}
                  className="site-input"
                />
                {fieldErrors[f.name] && <p className="mt-1.5 text-xs text-red-600">{fieldErrors[f.name]}</p>}
              </div>
            ))}
            <div>
              <label htmlFor="note" className="site-mono mb-2 block text-[11px] text-caption">
                Anything we should know?
              </label>
              <textarea
                id="note"
                name="note"
                rows={4}
                placeholder="Optional. What you sell, who you compete with, or what you want to find out."
                value={values.note}
                onChange={set("note")}
                aria-invalid={!!fieldErrors.note}
                className="site-input h-auto py-3"
              />
              {fieldErrors.note && <p className="mt-1.5 text-xs text-red-600">{fieldErrors.note}</p>}
            </div>
            <label className="site-box flex cursor-pointer items-center gap-3 px-3 py-3">
              <input
                name="sample_report"
                type="checkbox"
                checked={sampleReport}
                onChange={(e) => setSampleReport(e.target.checked)}
                className="h-4 w-4"
              />
              <span className="site-mono text-[11px] text-caption">
                Send me a sample report: builder prompts, three builds, one report
              </span>
            </label>
            {/* Honeypot: hidden from people, filled in by bots. */}
            <input
              name="trap"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={trap}
              onChange={(e) => setTrap(e.target.value)}
              className="hidden"
            />

            {error && <div className="site-error">{error}</div>}

            <button type="submit" disabled={loading || !ready} className="site-btn site-btn-primary w-full">
              {loading ? "Sending…" : "Request access"}
            </button>
            <p className="site-mono text-[10px] text-caption">We use your details only to reply to this request.</p>
          </form>
        )}

        <p className="mt-8 text-sm text-muted">
          Already a client?{" "}
          <Link href="/signin" className="font-semibold text-ink underline underline-offset-4">
            Sign in
          </Link>
        </p>
      </div>
      <SiteFooter />
    </main>
  );
}
