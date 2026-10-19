"use client";

export interface VerticalRadarPoint {
  id: string;
  name: string;
  short: string;
  you: number; // 0-100, brand's first-pick % in this vertical
  rival: number; // 0-100, strongest rival's first-pick % (0 if brand leads)
  brand: string;
  rivalName: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

/** Spider/vertical radar: one axis per vertical, 0-80% first pick. Solid
 *  green polygon = the brand, dashed coral polygon = the strongest rival.
 *  Faithful port of GR.verticalRadar. */
export default function VerticalRadar({ verts }: { verts: VerticalRadarPoint[] }) {
  const cx = 200;
  const cy = 190;
  const R = 140;
  const n = verts.length;
  const MAX = 80;
  if (n === 0) return null;

  const angleOf = (i: number) => -90 + (i * 360) / n;

  const grid = [20, 40, 60, 80].map((s) => (
    <polygon
      key={s}
      className="gr-grid"
      points={verts.map((_, i) => polar(cx, cy, (R * s) / MAX, angleOf(i)).map(round1).join(",")).join(" ")}
    />
  ));

  const ringLabels = [20, 40, 60, 80].map((s) => {
    const [x, y] = polar(cx, cy, (R * s) / MAX, -90 + 180 / n);
    return (
      <text key={s} className="gr-rl" x={round1(x + 3)} y={round1(y)}>
        {s}%
      </text>
    );
  });

  const spokes = verts.map((v, i) => {
    const [x, y] = polar(cx, cy, R, angleOf(i));
    return <line key={v.id} className="gr-spoke" x1={cx} y1={cy} x2={round1(x)} y2={round1(y)} />;
  });

  const poly = (key: "you" | "rival") =>
    verts
      .map((v, i) => polar(cx, cy, Math.max(2, (R * Math.min(v[key], MAX)) / MAX), angleOf(i)).map(round1).join(","))
      .join(" ");

  const points = (key: "you" | "rival", cls: string) =>
    verts.map((v, i) => {
      if (key === "rival" && v.rivalName === v.brand) return null; // brand leads: no separate rival point
      const [x, y] = polar(cx, cy, Math.max(2, (R * Math.min(v[key], MAX)) / MAX), angleOf(i));
      const who = key === "you" ? v.brand : v.rivalName;
      return (
        <circle
          key={`${key}-${v.id}`}
          className={`gr-pt ${cls}`}
          cx={round1(x)}
          cy={round1(y)}
          r={5}
          tabIndex={0}
          aria-label={`${v.name}, ${who} ${v[key]}% first pick`}
        />
      );
    });

  const labels = verts.map((v, i) => {
    const [x, y] = polar(cx, cy, R + 18, angleOf(i));
    const c = Math.cos((angleOf(i) * Math.PI) / 180);
    const s = Math.sin((angleOf(i) * Math.PI) / 180);
    const anchor = Math.abs(c) < 0.3 ? "middle" : c > 0 ? "start" : "end";
    const yy = s < -0.5 ? y - 6 : s > 0.5 ? y + 10 : y;
    return (
      <text key={v.id} className="gr-ax" x={round1(x)} y={round1(yy)} textAnchor={anchor}>
        {v.short}
      </text>
    );
  });

  return (
    <svg
      className="gr-spider mx-auto block h-auto w-full max-w-[460px]"
      viewBox="-60 0 520 390"
      role="img"
      aria-label="First-pick share per vertical, brand versus strongest rival"
    >
      {grid}
      {spokes}
      {ringLabels}
      <g>
        <polygon className="gr-riv" points={poly("rival")} />
        <polygon className="gr-you" points={poly("you")} />
      </g>
      {points("rival", "r")}
      {points("you", "y")}
      {labels}
    </svg>
  );
}
