"use client";

import { useState, useRef, useEffect } from "react";
import { Sparkles, Send } from "lucide-react";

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

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <div className="flex h-full flex-col rounded-lg border border-border bg-surface">
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <Sparkles className="h-6 w-6 text-accent" />
            {suggestionChips && suggestionChips.length > 0 && (
              <div className="mt-1 flex max-w-lg flex-wrap justify-center gap-1.5">
                {suggestionChips.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => handleSend(c.prompt)}
                    className="rounded-full border border-border bg-bg px-2.5 py-1 text-[11px] text-muted transition hover:border-accent hover:text-accent"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-lg px-4 py-2.5 text-sm whitespace-pre-wrap ${
                m.role === "user" ? "bg-accent text-accent-ink" : "bg-bg text-ink border border-border"
              }`}
            >
              {m.content}
              {m.sources && m.sources.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1 border-t border-border/50 pt-2">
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
          <div className="flex justify-start">
            <div className="rounded-lg border border-border bg-bg px-4 py-2.5 text-sm text-muted">Thinking…</div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm text-warning">
            {error}
          </div>
        )}
      </div>

      <div className="flex items-end gap-2 border-t border-border p-3">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder={
            rotatingPlaceholders && rotatingPlaceholders.length > 0 && messages.length === 0
              ? rotatingPlaceholders[placeholderIndex % rotatingPlaceholders.length]
              : `Ask about your visibility in ${brand}…`
          }
          className="max-h-32 flex-1 resize-none rounded-lg border border-border bg-bg px-3 py-2 text-sm text-ink placeholder-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
        />
        <button
          type="button"
          onClick={() => handleSend()}
          disabled={loading || !input.trim()}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-ink transition hover:bg-accent/90 disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
