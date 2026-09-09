// Real-time Supabase metrics subscription component
"use client";

import { useEffect, useState } from "react";
import type { OverviewMetrics } from "@/lib/metrics";

interface RealtimeMetricsProps {
  category: string;
  onMetricsUpdate?: (key: string, value: unknown) => void;
}

export function RealtimeMetricsListener({ category, onMetricsUpdate }: RealtimeMetricsProps) {
  const [isConnected, setIsConnected] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("Initializing...");

  useEffect(() => {
    // Check if Supabase is configured
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !key) {
      setStatusMessage("Supabase not configured");
      setIsConnected(false);
      return;
    }

    // Dynamically import Supabase to avoid build errors
    import("@supabase/supabase-js").then(({ createClient }) => {
      try {
        const supabase = createClient(url, key);

        // Subscribe to metrics_cache table changes for this category
        const channel = supabase
          .channel(`metrics-${category}`, {
            config: {
              broadcast: { self: true },
            },
          })
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "metrics_cache",
              filter: `category=eq.${category}`,
            },
            (payload) => {
              setLastUpdate(new Date().toLocaleTimeString());
              if (onMetricsUpdate && payload.new) {
                const row = payload.new as { key: string; value_json: string };
                try {
                  const value = JSON.parse(row.value_json);
                  onMetricsUpdate(row.key, value);
                } catch (e) {
                  console.error("Failed to parse metric JSON:", e);
                }
              }
            }
          )
          .subscribe((status) => {
            if (status === "SUBSCRIBED") {
              setIsConnected(true);
              setStatusMessage("Live updates enabled");
            } else if (status === "CHANNEL_ERROR") {
              setStatusMessage("Connection error");
              setIsConnected(false);
            } else if (status === "TIMED_OUT") {
              setStatusMessage("Connection timed out");
              setIsConnected(false);
            }
          });

        return () => {
          supabase.removeChannel(channel);
        };
      } catch (err) {
        console.error("Failed to set up real-time subscription:", err);
        setStatusMessage("Setup failed");
        setIsConnected(false);
      }
    }).catch(() => {
      setStatusMessage("Failed to load Supabase");
      setIsConnected(false);
    });
  }, [category, onMetricsUpdate]);

  return (
    <div className="flex items-center gap-2 text-xs">
      <div
        className={`h-2 w-2 rounded-full ${isConnected ? "bg-positive animate-pulse" : "bg-muted"}`}
      />
      <span className="text-muted">
        {statusMessage} {lastUpdate && `• Last update: ${lastUpdate}`}
      </span>
    </div>
  );
}
