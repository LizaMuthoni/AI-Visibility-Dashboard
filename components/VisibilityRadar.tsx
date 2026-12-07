"use client";

import { considered } from "@/lib/outcomes";
import { useState } from "react";

export interface VisibilityRadarRow {
  entityId: string;
  name: string;
  domain?: string | null;
  rank: number;
  first: number; // 0-100
  seen: number; // 0-100
  sov: number; // 0-100
  isBrand: boolean;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

/** Circular "visibility radar": distance from centre = how rarely a vendor
 *  is named (closer = named more often), blip size = first-pick share,
 *  angle = rank order. Faithful port of the GEO Radar design system's
 *  GR.visibilityRadar (see geo-radar app frontend/geo-radar/src/components/radar.js). */
export default function VisibilityRadar({ rows, labelTop = 7 }: { rows: VisibilityRadarRow[]; labelTop?: number }) {
  const [pinned, setPinned] = useState<string | null>(null);
  const cx = 200;
  const cy = 200;
  const R = 165;
  const n = rows.length;
  if (n === 0) return null;

  const angleOf = (i: number) => -90 + i * (360 / n) + (i ? 8 : 0);
  const labelled = new Set(
    [...rows]
      .sort((a, b) => b.first - a.first)
      .slice(0, labelTop)
      .map((r) => r.entityId)
  );

  const rings = [25, 50, 75].map((s) => {
    const r = (1 - s / 100) * R;
    return (
      <g key={s}>
        <circle className="gr-ring" cx={cx} cy={cy} r={round1(r)} />
        <text className="gr-rl" x={round1(cx + r)} y={cy + 14} textAnchor="middle">
          {s}%
        </text>
      </g>
    );
  });

  const blips = rows.map((r, i) => {
    const ang = angleOf(i);
    const dist = Math.max(10, (1 - r.seen / 100) * R);
    const [x, y] = polar(cx, cy, dist, ang);
    const size = 5 + r.first * 0.33;
    const [lx, ly] = polar(x, y, size + 7, ang);
    const c = Math.cos((ang * Math.PI) / 180);
    const s = Math.sin((ang * Math.PI) / 180);
    const anchor = Math.abs(c) < 0.3 ? "middle" : c > 0 ? "start" : "end";
    const dy = s > 0.3 ? 10 : s < -0.3 ? -2 : 4;
    const delay = 0.25 + (((ang + 90) % 360) / 360) * 1.3;
    const showLabel = labelled.has(r.entityId) || r.isBrand;
    const isPinned = pinned === r.entityId;
    const fill = r.isBrand ? "var(--k-accent)" : "var(--k-rival)";

    return (
      <g
        key={r.entityId}
        className={`gr-blip${r.isBrand ? " brand" : ""}${showLabel ? "" : " lbl-hide"}${isPinned ? " on" : ""}`}
        style={{ "--d": `${round1(delay)}s` } as React.CSSProperties}
        tabIndex={0}
        role="button"
        aria-label={`${r.name}: ${Math.round(r.first)}% installed, ${Math.round(considered(r.seen, r.first))}% considered`}
        onClick={() => setPinned((p) => (p === r.entityId ? null : r.entityId))}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setPinned((p) => (p === r.entityId ? null : r.entityId));
          }
        }}
      >
        <circle className="gr-hl" cx={round1(x)} cy={round1(y)} r={round1(size + 5)} stroke={fill} />
        <circle className="gr-b" cx={round1(x)} cy={round1(y)} r={round1(size)} fill={fill} />
        <text x={round1(lx)} y={round1(ly + dy)} textAnchor={anchor}>
          {r.name}
        </text>
      </g>
    );
  });

  const [sx, sy] = polar(cx, cy, R, -90);
  const [ex, ey] = polar(cx, cy, R, -60);

  return (
    <svg
      className="gr-radar mx-auto block h-auto w-full max-w-[420px]"
      viewBox="-30 -10 460 420"
      role="img"
      aria-label="Visibility radar: distance from centre shows how often each brand is mentioned (installed or considered), dot size shows installed share"
    >
      <circle className="gr-disc" cx={cx} cy={cy} r={R} />
      <circle className="gr-ring" cx={cx} cy={cy} r={R} />
      {rings}
      <text className="gr-rl" x={cx + R} y={cy + 14} textAnchor="middle">
        0%
      </text>
      <line className="gr-ring" x1={cx - R} y1={cy} x2={cx + R} y2={cy} />
      <line className="gr-ring" x1={cx} y1={cy - R} x2={cx} y2={cy + R} />
      <path
        className="gr-sweep"
        d={`M${cx} ${cy}L${round1(sx)} ${round1(sy)}A${R} ${R} 0 0 1 ${round1(ex)} ${round1(ey)}Z`}
        fill="url(#gr-sweep-grad)"
      />
      <defs>
        <radialGradient id="gr-sweep-grad">
          <stop offset="0" stopColor="var(--k-radar-sweep)" />
          <stop offset="1" stopColor="var(--k-radar-sweep-end)" />
        </radialGradient>
      </defs>
      {blips}
    </svg>
  );
}
