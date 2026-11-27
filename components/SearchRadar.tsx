"use client";

import { useEffect, useMemo, useState } from "react";
import { Send, Sparkles } from "lucide-react";

export interface SearchRadarSuggestion {
  id: string;
  label: string;
  prompt: string;
}

interface AnswerState {
  question: string;
  loading: boolean;
  answer: string | null;
  sources: { session_id: string; agent: string }[];
  error: string | null;
  report?: { url: string; label: string } | null;
}

const W = 760;
const H = 300;
const OX = 380;
const OY = 268;
const R = 250;

function polar(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  // Rounded so server/client floating-point rounding of Math.cos/sin never
  // disagrees in the last decimal, which otherwise trips a hydration mismatch.
  const round = (n: number) => Math.round(n * 100) / 100;
  return [round(OX + r * Math.cos(a)), round(OY + r * Math.sin(a))];
}

function placeSuggestions(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    ang: 198 + i * (144 / Math.max(1, n - 1)),
    r: R * (i % 2 ? 0.58 : 0.86),
  }));
}

/** Half-circle "search radar": the Ask bar sits at its origin, one blip per
 *  suggestion, a beam sweeps and a bubble cycles through what to ask.
 *  Faithful port of the GEO Radar design system's GR.searchRadar. */
export default function SearchRadar({
  category,
  brand,
  suggestions,
  onAsk,
}: {
  category: string;
  brand: string;
  suggestions: SearchRadarSuggestion[];
  /** When set, questions are handed to the parent (the Context Manager chat) instead of answered inline. */
  onAsk?: (question: string) => void;
}) {
  const [input, setInput] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [reduced, setReduced] = useState(false);
  const [state, setState] = useState<AnswerState | null>(null);
  const positions = useMemo(() => placeSuggestions(suggestions.length), [suggestions.length]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
  }, []);

  useEffect(() => {
    if (reduced || suggestions.length < 2) return;
    const timer = setInterval(() => setActiveIdx((i) => (i + 1) % suggestions.length), 4200);
    return () => clearInterval(timer);
  }, [reduced, suggestions.length]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || state?.loading) return;
    if (onAsk) {
      setInput("");
      onAsk(q);
      return;
    }
    setState({ question: q, loading: true, answer: null, sources: [], error: null });
    try {
      const res = await fetch("/api/context-manager", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, message: q }),
      });
      const json = await res.json();
      if (!res.ok || json?.ok === false) {
        setState({ question: q, loading: false, answer: null, sources: [], error: json?.error || "Something went wrong." });
      } else {
        setState({ question: q, loading: false, answer: json.answer, sources: json.sources ?? [], error: null, report: json.report ?? null });
      }
    } catch (err) {
      setState({ question: q, loading: false, answer: null, sources: [], error: (err as Error).message });
    }
    setInput("");
  }

  if (reduced) {
    return (
      <div className="mx-auto max-w-2xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-1.5 pl-3 shadow-sm"
        >
          <Sparkles className="h-4 w-4 shrink-0 text-accent" />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask anything about ${brand}'s AI visibility`}
            className="flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder-muted"
          />
          <button type="submit" className="gr-go" aria-label="Ask" disabled={!input.trim()}>
            <Send className="h-4 w-4" />
          </button>
        </form>
        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          {suggestions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => ask(s.prompt)}
              className="rounded-full border border-border bg-bg px-3 py-1 text-xs text-muted transition hover:border-accent hover:text-accent"
            >
              {s.label}
            </button>
          ))}
        </div>
        {renderAnswer(state, setState)}
      </div>
    );
  }

  const [bx, by] = polar(R, 180);
  const [ex, ey] = polar(R, 205);

  return (
    <div>
      <div className="gr-sradar" style={{ "--ox": `${OX}px`, "--oy": `${OY}px` } as React.CSSProperties}>
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <defs>
            <clipPath id="gr-sclip">
              <path d={`M${OX - R} ${OY}A${R} ${R} 0 0 1 ${OX + R} ${OY}Z`} />
            </clipPath>
            <linearGradient id="gr-beamg" gradientUnits="userSpaceOnUse" x1={ex} y1={ey} x2={bx} y2={by}>
              <stop offset="0" stopColor="var(--k-radar-sweep)" />
              <stop offset="1" stopColor="var(--k-radar-sweep-end)" />
            </linearGradient>
          </defs>
          <path className="gr-disc" d={`M${OX - R} ${OY}A${R} ${R} 0 0 1 ${OX + R} ${OY}Z`} />
          {[0.33, 0.66, 1].map((k) => (
            <path key={k} className="gr-ring" d={`M${OX - R * k} ${OY}A${R * k} ${R * k} 0 0 1 ${OX + R * k} ${OY}`} />
          ))}
          {[210, 240, 270, 300, 330].map((a) => {
            const [x, y] = polar(R, a);
            return <line key={a} className="gr-spoke" x1={OX} y1={OY} x2={x} y2={y} />;
          })}
          <g clipPath="url(#gr-sclip)">
            <g className="gr-beam">
              <path d={`M${OX} ${OY}L${bx} ${by}A${R} ${R} 0 0 1 ${ex} ${ey}Z`} fill="url(#gr-beamg)" />
            </g>
          </g>
          {suggestions.map((s, i) => {
            const [x, y] = polar(positions[i].r, positions[i].ang);
            return <circle key={s.id} className={`gr-sb${i === activeIdx ? " on" : ""}`} cx={x} cy={y} r={i === activeIdx ? 6 : 4} />;
          })}
        </svg>

        {suggestions.map((s, i) => {
          const [x, y] = polar(positions[i].r, positions[i].ang);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => ask(s.prompt)}
              className={`gr-bub${i === activeIdx ? " on" : ""}`}
              style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` }}
            >
              <span>{s.label}</span>
              <small>{s.prompt}</small>
            </button>
          );
        })}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="gr-sbar gr-sbar--floating"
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
          <label className="sr-only" htmlFor="gr-ask-input">
            Ask about {brand}&apos;s visibility
          </label>
          <input
            id="gr-ask-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask anything about ${brand}'s AI visibility`}
          />
          <button type="submit" className="gr-go" aria-label="Ask" disabled={!input.trim()}>
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      {renderAnswer(state, setState)}
    </div>
  );
}

function renderAnswer(
  state: AnswerState | null,
  setState: React.Dispatch<React.SetStateAction<AnswerState | null>>
) {
  if (!state) return null;
  return (
    <div className={`gr-answer${state.loading ? " busy" : ""}`}>
      <button type="button" className="gr-x" onClick={() => setState(null)} aria-label="Close">
        ×
      </button>
      {state.loading ? (
        <h3>Scanning sessions…</h3>
      ) : state.error ? (
        <>
          <h3>Couldn&apos;t answer that</h3>
          <p className="text-warning">{state.error}</p>
        </>
      ) : (
        <>
          <h3>{state.question}</h3>
          <p>{state.answer}</p>
          {state.sources.length > 0 && (
            <div className="gr-src">
              {state.sources.map((s) => `${s.agent} · ${s.session_id}`).join("  ·  ")}
            </div>
          )}
          {state.report && (
            <a href={state.report.url} className="gr-report-link">
              {state.report.label}
            </a>
          )}
        </>
      )}
    </div>
  );
}
