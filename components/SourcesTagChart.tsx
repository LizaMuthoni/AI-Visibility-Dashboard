"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { TAG_LABELS } from "./TagChip";

const TAG_COLORS: Record<string, string> = {
  yours: "var(--k-accent)",
  rival: "var(--k-chart-neutral)",
  "publish-here": "var(--k-positive)",
  "your-listing": "var(--k-accent)",
  "request-mention": "var(--k-warning)",
  standard: "var(--k-chart-seen)",
  news: "var(--k-chart-seen)",
  diy: "var(--k-chart-seen)",
  "code-host": "#4f7cff",
  "package-registry": "#8b5cf6",
  docs: "#0ea5a4",
  community: "#f59e0b",
  "open-source": "#22a06b",
  comparison: "#ec6f8b",
  blog: "#a3a3a3",
  video: "#ef4444",
  vendor: "#94a3b8",
  unclassified: "var(--k-border)",
};

interface SourcesTagChartProps {
  data: { tag: string; count: number }[];
}

/** Donut chart of how many sources fall into each tag bucket (yours /
 *  rival / publish-here / ...), so the Sources page opens with an
 *  at-a-glance read instead of just a dense table. */
export default function SourcesTagChart({ data }: SourcesTagChartProps) {
  const chartData = data.map((d) => ({ name: TAG_LABELS[d.tag] ?? d.tag, value: d.count, tag: d.tag }));

  return (
    <div className="flex h-48 items-center">
      <ResponsiveContainer width="60%" height="100%">
        <PieChart>
          <Pie data={chartData} dataKey="value" nameKey="name" innerRadius="50%" outerRadius="85%" paddingAngle={2}>
            {chartData.map((d) => (
              <Cell key={d.tag} fill={TAG_COLORS[d.tag] ?? "var(--k-border)"} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              background: "var(--k-popover)",
              border: "1px solid var(--k-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="shrink-0 space-y-1.5 text-xs">
        {chartData.map((d) => (
          <div key={d.tag} className="flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: TAG_COLORS[d.tag] ?? "var(--k-border)" }} />
            <span className="text-ink">{d.name}</span>
            <span className="text-muted">{d.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
