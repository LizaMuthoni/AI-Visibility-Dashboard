interface RankBadgeProps {
  position: number | null;
}

/**
 * Brand-position badge: 1 = green "installed" (the agent's position-1
 * recommendation), 2-3 = amber "considered", >3 = grey "considered", null = red
 * "not considered".
 */
export default function RankBadge({ position }: RankBadgeProps) {
  let text: string;
  let style: string;

  if (position === null || position === undefined) {
    text = "not considered";
    style = "bg-accent/10 text-accent border-accent/30";
  } else if (position === 1) {
    text = "installed";
    style = "bg-positive/15 text-positive border-positive/30";
  } else if (position <= 3) {
    text = `considered #${position}`;
    style = "bg-warning/20 text-warning-ink border-warning/40";
  } else {
    text = `considered #${position}`;
    style = "bg-bg text-muted border-border";
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${style}`}
    >
      {text}
    </span>
  );
}
