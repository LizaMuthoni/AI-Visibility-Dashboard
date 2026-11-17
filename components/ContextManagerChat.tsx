"use client";

import { useState, useRef, useEffect } from "react";
import { Sparkles, Send, User, Download, FileSpreadsheet, Bot, Copy, Check } from "lucide-react";
import FixImpactChart from "./FixImpactChart";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: { n?: number; session_id: string; agent: string }[];
  chart?: { title: string; bars: { label: string; value: number; highlight?: boolean }[] } | null;
  fixAction?: { title: string; draft: string } | null;
  report?: { url: string; label: string } | null;
}

interface ContextManagerChatProps {
  category: string;
  brand: string;
  sessionId: string | null;
  initialMessages?: ChatMessage[];
  onSessionCreated?: (sessionId: string) => void;
  /** Set by a parent (e.g. the Overview quick-topic chips) to auto-send a
   *  canned question; cleared via onPrefillConsumed once sent. */
  prefillMessage?: string | null;
  onPrefillConsumed?: () => void;
  /** Suggestion chips shown in the empty state (used by the Overview/Context
   *  Manager hero panels) in place of the generic "Ask about {brand}'s
   *  visibility" copy - the headline itself now renders above the chatbox. */
  suggestionChips?: { label: string; prompt: string }[];
  /** When provided and the chat is empty/idle, the textarea placeholder
   *  cycles through these strings instead of showing a static prompt. */
  rotatingPlaceholders?: string[];
  /** Set when the user is chatting "as" a custom Build Agent persona, or
   *  inside a Project - both just tag the created/continued chat session
   *  server-side (see app/api/context-manager/route.ts). */
  agentId?: string | null;
  projectId?: string | null;
}

/** Rendered with key={sessionId ?? "new"} by the parent harness so switching
 *  between past chats (or starting a new one) always remounts with a clean,
 *  correctly-seeded message list instead of carrying over stale state. */
export default function ContextManagerChat({
  category,
  brand,
  sessionId,
  initialMessages = [],
  onSessionCreated,
  prefillMessage,
  onPrefillConsumed,
  suggestionChips,
  rotatingPlaceholders,
  agentId,
  projectId,
}: ContextManagerChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(sessionId);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [highlightedSource, setHighlightedSource] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  function citationKey(msgIndex: number, n: number) {
    return `${msgIndex}-${n}`;
  }

  function handleCitationClick(msgIndex: number, n: number) {
    const key = citationKey(msgIndex, n);
    document.getElementById(`source-${key}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setHighlightedSource(key);
    setTimeout(() => setHighlightedSource((cur) => (cur === key ? null : cur)), 2000);
  }

  /** Splits an assistant answer on "[n]" citation markers and renders each
   *  one as a clickable link that scrolls to/flashes the matching entry in
   *  the source chips below - lets someone verify a specific claim instead
   *  of only seeing an undifferentiated list of sources at the end. */
  function renderContent(content: string, msgIndex: number, sources?: ChatMessage["sources"]) {
    if (!sources || sources.length === 0) return content;
    const parts = content.split(/(\[\d+\])/g);
    return parts.map((part, i) => {
      const match = part.match(/^\[(\d+)\]$/);
      const n = match ? Number(match[1]) : null;
      const hasSource = n !== null && sources.some((s) => s.n === n);
      if (n !== null && hasSource) {
        return (
          <button
            key={i}
            type="button"
            onClick={() => handleCitationClick(msgIndex, n)}
            className="font-medium text-accent underline decoration-dotted underline-offset-2 hover:text-accent/80"
          >
            [{n}]
          </button>
        );
      }
      return <span key={i}>{part}</span>;
    });
  }

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    if (prefillMessage) {
      handleSend(prefillMessage);
      onPrefillConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillMessage]);

  useEffect(() => {
    if (!rotatingPlaceholders || rotatingPlaceholders.length < 2 || messages.length > 0 || input) return;
    const timer = setInterval(() => {
      setPlaceholderIndex((i) => (i + 1) % rotatingPlaceholders.length);
    }, 3200);
    return () => clearInterval(timer);
  }, [rotatingPlaceholders, messages.length, input]);


  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || loading) return;

    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(nextMessages);
    setInput("");
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/context-manager", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          message: text,
          sessionId: activeSessionId,
          agentId: agentId ?? undefined,
          projectId: projectId ?? undefined,
          history: nextMessages.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(json?.error || "Something went wrong.");
        return;
      }

      // Streamed as newline-delimited JSON - "token" lines append to a
      // growing assistant message in real time, "final" carries the
      // metadata (sources/chart/sessionId/etc), "error" can show up
      // mid-stream since the HTTP status is already committed by then.
      let assistantIndex = -1;
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      function appendToken(value: string) {
        setMessages((prev) => {
          if (assistantIndex === -1) {
            assistantIndex = prev.length;
            return [...prev, { role: "assistant", content: value }];
          }
          const next = [...prev];
          next[assistantIndex] = { ...next[assistantIndex], content: next[assistantIndex].content + value };
          return next;
        });
      }

      function applyFinal(line: Record<string, unknown>) {
        setMessages((prev) => {
          const next = [...prev];
          if (assistantIndex === -1) {
            assistantIndex = next.length;
            next.push({ role: "assistant", content: (line.answer as string) ?? "" });
          } else if (typeof line.answer === "string") {
            next[assistantIndex] = { ...next[assistantIndex], content: line.answer };
          }
          next[assistantIndex] = {
            ...next[assistantIndex],
            sources: (line.sources as ChatMessage["sources"]) ?? next[assistantIndex].sources,
            chart: (line.chart as ChatMessage["chart"]) ?? null,
            fixAction: (line.fixAction as ChatMessage["fixAction"]) ?? null,
            report: (line.report as ChatMessage["report"]) ?? null,
          };
          return next;
        });
        const nextSessionId = line.sessionId as string | undefined;
        if (nextSessionId && nextSessionId !== activeSessionId) {
          setActiveSessionId(nextSessionId);
          onSessionCreated?.(nextSessionId);
        }
      }

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const parsed = JSON.parse(line) as Record<string, unknown>;
            if (parsed.type === "token") appendToken(parsed.value as string);
            else if (parsed.type === "final") applyFinal(parsed);
            else if (parsed.type === "error") setError((parsed.error as string) || "Something went wrong.");
          }
        }
        if (buffer.trim()) {
          try {
            const parsed = JSON.parse(buffer) as Record<string, unknown>;
            if (parsed.type === "final") applyFinal(parsed);
          } catch {
            // Ignore a trailing partial line.
          }
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_1px_3px_rgba(0,0,0,0.06),0_8px_24px_rgba(0,0,0,0.04)]">
      <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto p-5">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-5 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-accent/25 to-accent/5">
              <Sparkles className="h-6 w-6 text-accent" />
            </div>
            {suggestionChips && suggestionChips.length > 0 && (
              <div className="grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                {suggestionChips.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => handleSend(c.prompt)}
                    className="group flex items-center gap-2 rounded-xl border border-border bg-bg px-3.5 py-2.5 text-left text-xs font-medium text-ink transition hover:-translate-y-0.5 hover:border-accent/50 hover:bg-accent-soft hover:shadow-md"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted transition group-hover:text-accent" />
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`flex items-end gap-2.5 ${m.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                m.role === "user" ? "bg-accent text-accent-ink" : "bg-accent-soft text-accent"
              }`}
            >
              {m.role === "user" ? <User className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
            </div>
            <div
              className={`max-w-[78%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
                m.role === "user"
                  ? "rounded-br-sm bg-accent text-accent-ink"
                  : "rounded-bl-sm border border-border bg-bg text-ink"
              }`}
            >
              {renderContent(m.content, i, m.sources)}
              {m.sources && m.sources.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1 border-t border-border/50 pt-2">
                  {m.sources.map((s) => (
                    <span
                      key={s.session_id}
                      id={s.n !== undefined ? `source-${citationKey(i, s.n)}` : undefined}
                      className={`rounded-full border px-2 py-0.5 text-[10px] text-muted transition ${
                        s.n !== undefined && highlightedSource === citationKey(i, s.n)
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-border bg-surface"
                      }`}
                    >
                      {s.n !== undefined ? `[${s.n}] ` : ""}
                      {s.agent} · {s.session_id}
                    </span>
                  ))}
                </div>
              )}
              {m.chart && m.chart.bars.length > 0 && (
                <div className="mt-2.5 rounded-lg border border-border/60 bg-surface p-2.5">
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                    {m.chart.title}
                  </div>
                  <FixImpactChart bars={m.chart.bars} />
                </div>
              )}
              {m.fixAction && <FixActionCard title={m.fixAction.title} draft={m.fixAction.draft} />}
              {m.report && (
                <a
                  href={m.report.url}
                  className="mt-2.5 flex w-fit items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/10 px-3 py-1.5 text-xs font-medium text-accent transition hover:bg-accent/20"
                >
                  <Download className="h-3.5 w-3.5" /> {m.report.label}
                </a>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-end gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
              <Sparkles className="h-3.5 w-3.5" />
            </div>
            <div className="flex items-center gap-1 rounded-2xl rounded-bl-sm border border-border bg-bg px-4 py-3">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" />
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm text-warning">
            {error}
          </div>
        )}
      </div>

      <div className="border-t border-border bg-bg/40 p-3">
        <div className="mx-auto mb-2 flex w-full max-w-2xl flex-wrap justify-end gap-1.5">
          <a
            href={`/api/export/report?category=${category}&format=csv`}
            className="flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-accent"
          >
            <Download className="h-3 w-3" /> Export CSV
          </a>
          <a
            href={`/api/export/report?category=${category}&format=pdf`}
            className="flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-accent"
          >
            <Download className="h-3 w-3" /> Export PDF
          </a>
          <ExportToSheetsButton category={category} />
          <ExportToAirtableButton category={category} />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="gr-sbar mx-auto w-full max-w-2xl"
        >
          <span className="gr-sico" aria-hidden="true">
            <svg viewBox="0 0 48 48">
              <circle className="gr-disc" cx="24" cy="24" r="22" />
              <circle className="gr-ring" cx="24" cy="24" r="22" />
              <circle className="gr-ring" cx="24" cy="24" r="14" />
              <circle className="gr-ring" cx="24" cy="24" r="6" />
              <path className="gr-mini-sweep" d="M24 24L24 2A22 22 0 0 1 43 13Z" fill="var(--k-radar-sweep)" />
              <circle cx="24" cy="24" r="3" fill="var(--k-accent)" />
            </svg>
          </span>
          <label className="sr-only" htmlFor="context-manager-ask-input">
            Ask about {brand}&apos;s visibility
          </label>
          <input
            id="context-manager-ask-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              rotatingPlaceholders && rotatingPlaceholders.length > 0 && messages.length === 0
                ? rotatingPlaceholders[placeholderIndex % rotatingPlaceholders.length]
                : `Ask about your visibility in ${brand}…`
            }
          />
          <button type="submit" className="gr-go" aria-label="Ask" disabled={loading || !input.trim()}>
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

/** Shown inline when the chat ran a fix for the user ("run the fix list
 *  item X") instead of only answering a question. */
function FixActionCard({ title, draft }: { title: string; draft: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // no-op
    }
  }

  return (
    <div className="mt-2.5 rounded-lg border border-accent/30 bg-accent/5 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-accent">
          <Bot className="h-3.5 w-3.5" /> Ran fix: {title}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-[11px] text-muted transition hover:text-accent"
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-bg p-2 font-mono text-[11px] leading-relaxed text-ink">
        {draft}
      </pre>
    </div>
  );
}

/** "Export to Google Sheets" - shows a connect prompt if this category
 *  hasn't connected Google Sheets yet (see lib/integrations.ts's
 *  "google_sheets" provider), otherwise creates/updates a sheet with the
 *  current report and opens it. */
function ExportToSheetsButton({ category }: { category: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState(false);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setPendingApproval(false);
    try {
      const res = await fetch("/api/export/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        if (json?.connectUrl) {
          window.location.href = json.connectUrl;
          return;
        }
        setError(json?.error || "Failed to export");
        return;
      }
      if (json.pendingApproval) {
        setPendingApproval(true);
        setError("Export request is waiting for approval. Review it in Approvals.");
        return;
      }
      window.open(json.url, "_blank", "noreferrer");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-accent disabled:opacity-50"
      >
        <FileSpreadsheet className="h-3 w-3" />
        {busy ? "Exporting…" : "Export to Sheets"}
      </button>
      {error && <p className="absolute right-0 top-full mt-1 w-56 text-[10px] text-warning">{error} {pendingApproval && <a className="underline" href={`/approvals?category=${encodeURIComponent(category)}`}>Open</a>}</p>}
    </div>
  );
}

/** "Export to Airtable" - same shape as ExportToSheetsButton but for the
 *  "airtable" apikey provider (Personal Access Token + base id, connected
 *  via Connect Tools - no OAuth app to configure). */
function ExportToAirtableButton({ category }: { category: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState(false);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setPendingApproval(false);
    try {
      const res = await fetch("/api/export/airtable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.needsConnect ? "Connect Airtable first (Connect Tools)" : json?.error || "Failed to export");
        return;
      }
      if (json.pendingApproval) {
        setPendingApproval(true);
        setError("Export request is waiting for approval. Review it in Approvals.");
        return;
      }
      window.open(json.url, "_blank", "noreferrer");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-accent disabled:opacity-50"
      >
        <FileSpreadsheet className="h-3 w-3" />
        {busy ? "Exporting…" : "Export to Airtable"}
      </button>
      {error && <p className="absolute right-0 top-full mt-1 w-56 text-[10px] text-warning">{error} {pendingApproval && <a className="underline" href={`/approvals?category=${encodeURIComponent(category)}`}>Open</a>}</p>}
    </div>
  );
}
