"use client";

import { useState, useRef, useEffect } from "react";
import { Sparkles, Send, User } from "lucide-react";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: { session_id: string; agent: string }[];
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
}: ContextManagerChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(sessionId);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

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
          history: nextMessages.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = await res.json();
      if (!res.ok || json?.ok === false) {
        setError(json?.error || "Something went wrong.");
      } else {
        setMessages((prev) => [...prev, { role: "assistant", content: json.answer, sources: json.sources }]);
        if (json.sessionId && json.sessionId !== activeSessionId) {
          setActiveSessionId(json.sessionId);
          onSessionCreated?.(json.sessionId);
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
              {m.content}
              {m.sources && m.sources.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1 border-t border-border/50 pt-2">
                  {m.sources.map((s) => (
                    <span
                      key={s.session_id}
                      className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] text-muted"
                    >
                      {s.agent} · {s.session_id}
                    </span>
                  ))}
                </div>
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
