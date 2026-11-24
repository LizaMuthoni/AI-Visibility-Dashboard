"use client";

import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

interface TrendChartProps {
  points: { date: string; firstPct: number; seenPct: number }[];
}

/** Visibility over time - only renders once there are at least 2 snapshots
 *  (one point can't show a trend); otherwise the caller should show a
 *  "check back after the next ingest run" message instead. */
export default function TrendChart({ points }: TrendChartProps) {
  const data = points.map((p) => ({
    date: new Date(p.date).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    "Recommended first": Math.round(p.firstPct * 100),
    Seen: Math.round(p.seenPct * 100),
  }));

  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ left: 0, right: 16, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--k-border)" />
          <XAxis dataKey="date" stroke="var(--k-muted)" fontSize={11} />
          <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} stroke="var(--k-muted)" fontSize={11} width={36} />
          <Tooltip
            contentStyle={{
              background: "var(--k-popover)",
              border: "1px solid var(--k-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value) => `${value}%`}
          />
          <Line type="monotone" dataKey="Recommended first" stroke="var(--k-accent)" strokeWidth={2} dot={{ r: 3 }} />
          <Line type="monotone" dataKey="Seen" stroke="var(--k-chart-neutral)" strokeWidth={2} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
