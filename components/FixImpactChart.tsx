"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface FixChartData {
  title: string;
  bars: { label: string; value: number; highlight?: boolean }[];
}

interface FixImpactChartProps {
  bars: { label: string; value: number; highlight?: boolean }[];
}

/** Small horizontal bar comparison used inside a fix card: real current
 *  numbers only (brand vs. top competitor in the matched vertical, or
 *  first-pick vs. seen when the brand already leads) - never a fabricated
 *  "after" projection. */
export default function FixImpactChart({ bars }: FixImpactChartProps) {
  return (
    <div className="h-28">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={bars} layout="vertical" margin={{ left: 8, right: 24 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--k-border)" horizontal={false} />
          <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} stroke="var(--k-muted)" fontSize={11} />
          <YAxis type="category" dataKey="label" width={100} stroke="var(--k-muted)" fontSize={11} />
          <Tooltip
            contentStyle={{
              background: "var(--k-popover)",
              border: "1px solid var(--k-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value) => `${value}%`}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]}>
            {bars.map((b, i) => (
              <Cell key={i} fill={b.highlight ? "var(--k-accent)" : "var(--k-chart-neutral)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
