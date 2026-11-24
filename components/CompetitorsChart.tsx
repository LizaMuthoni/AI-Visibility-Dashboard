"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

interface CompetitorsChartProps {
  data: { name: string; first: number; seen: number; isBrand: boolean }[];
}

/** Horizontal grouped bar chart: first-pick % vs seen % per entity, brand
 *  row highlighted in accent so it's immediately scannable at a glance. */
export default function CompetitorsChart({ data }: CompetitorsChartProps) {
  const chartData = data.map((d) => ({
    name: d.name.length > 16 ? `${d.name.slice(0, 15)}…` : d.name,
    "Recommended first": d.first,
    Seen: d.seen,
    isBrand: d.isBrand,
  }));

  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ left: 8, right: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--k-border)" horizontal={false} />
          <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} stroke="var(--k-muted)" fontSize={11} />
          <YAxis type="category" dataKey="name" width={110} stroke="var(--k-muted)" fontSize={11} />
          <Tooltip
            contentStyle={{
              background: "var(--k-popover)",
              border: "1px solid var(--k-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value) => `${value}%`}
          />
          <Bar dataKey="Seen" fill="var(--k-chart-seen)" radius={[0, 4, 4, 0]} />
          <Bar dataKey="Recommended first" radius={[0, 4, 4, 0]}>
            {chartData.map((d, i) => (
              <Cell key={i} fill={d.isBrand ? "var(--k-accent)" : "var(--k-chart-neutral)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
