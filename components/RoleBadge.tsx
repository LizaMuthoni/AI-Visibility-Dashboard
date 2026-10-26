const ROLE_STYLES: Record<string, string> = {
  admin: "bg-accent/10 text-accent border-accent/25",
  client: "bg-positive-soft text-positive-ink border-positive/30",
  team: "bg-accent/10 text-accent border-accent/25",
};

const ROLE_LABELS: Record<string, string> = {
  admin: "Team",
  client: "Client",
  team: "Team",
};

/** Small pill used to tell client accounts apart from team/admin accounts
 *  wherever both can appear together (e.g. the Monitoring feed). */
export default function RoleBadge({ role, className = "" }: { role: string; className?: string }) {
  const style = ROLE_STYLES[role] ?? "bg-neutral-soft text-muted border-border";
  const label = ROLE_LABELS[role] ?? role;
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${style} ${className}`}
    >
      {label}
    </span>
  );
}
