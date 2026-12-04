"use client";

import { useEffect, useState } from "react";

export interface ConnectionState {
  loaded: boolean;
  /** The platform's own agent can run (server has its OpenRouter key). */
  platformReady: boolean;
  ownLlmConnected: boolean;
  /** The customer's own assistant (MCP): connected = used recently, waiting = token issued but never used. */
  assistant: { state: "none" | "waiting" | "connected"; lastUsedAt: string | null };
}

const INITIAL: ConnectionState = {
  loaded: false,
  platformReady: true,
  ownLlmConnected: false,
  assistant: { state: "none", lastUsedAt: null },
};

type ProviderRow = { id: string; configured?: boolean; connected?: boolean };
type TokenRow = { provider: string; expires_at: string; last_used_at: string | null; revoked_at: string | null };

/** What is actually connected for a category, so actions are only offered when
 *  they can work. Stays "not loaded" (and assumes the platform is available)
 *  if the lookup fails, e.g. for signed-out sample viewers. */
export function useConnectionState(category: string, enabled = true): ConnectionState {
  const [state, setState] = useState<ConnectionState>(INITIAL);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(`/api/integrations?category=${encodeURIComponent(category)}`)
      .then((res) => res.json())
      .then((json) => {
        if (cancelled || !json?.ok) return;
        const providers: ProviderRow[] = json.providers ?? [];
        const tokens: TokenRow[] = json.tokens ?? [];
        const live = tokens.filter((t) => t.provider === "mcp" && !t.revoked_at && Date.parse(t.expires_at) > Date.now());
        const lastUsed = live.map((t) => t.last_used_at).filter((d): d is string => !!d).sort().pop() ?? null;
        setState({
          loaded: true,
          platformReady:
            typeof json.platformReady === "boolean"
              ? json.platformReady
              : providers.some((p) => (p.id === "chatgpt" || p.id === "claude") && p.configured),
          ownLlmConnected: !!providers.find((p) => p.id === "own_llm")?.connected,
          assistant: { state: live.length === 0 ? "none" : lastUsed ? "connected" : "waiting", lastUsedAt: lastUsed },
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [category, enabled]);

  return state;
}
