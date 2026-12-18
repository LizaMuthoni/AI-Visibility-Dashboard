import type { ReactNode } from "react";
import Link from "next/link";
import { isReportRoute } from "@/lib/navMenu";

interface ReportNavLinkProps {
  href: string;
  className: string;
  title?: string;
  children: ReactNode;
  onNavigate?: () => void;
}

/** Keep the browser in charge of the five report pages, including before
 * hydration. Other menu destinations retain Next's client-side transitions. */
export default function ReportNavLink({ href, onNavigate, ...props }: ReportNavLinkProps) {
  if (!isReportRoute(href)) return <Link {...props} href={href} onNavigate={onNavigate} />;
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
          onNavigate?.();
        }
      }}
    />
  );
}
