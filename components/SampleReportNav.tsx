"use client";

import Link from "next/link";
import ReportNavLink from "./ReportNavLink";
import { usePathname } from "next/navigation";
import { PUBLIC_SAMPLE_CATEGORY, PUBLIC_SAMPLE_NAV } from "@/lib/publicSample";

/** Navigation between the sample report's pages for signed-out visitors. */
export default function SampleReportNav() {
  const pathname = usePathname();
  if (pathname.startsWith("/case-study")) return null;

  return (
    <nav className="flex flex-wrap items-center gap-1 border-b border-border bg-surface px-4 py-2 text-xs">
      <span className="mr-2 font-medium text-muted">Sample report</span>
      {PUBLIC_SAMPLE_NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <ReportNavLink
            key={item.href}
            href={`${item.href}?category=${PUBLIC_SAMPLE_CATEGORY}`}
            className={`rounded-full px-2.5 py-1 transition ${
              active ? "bg-accent/10 font-medium text-accent" : "text-muted hover:text-ink"
            }`}
          >
            {item.label}
          </ReportNavLink>
        );
      })}
      <Link href="/signin" className="ml-auto font-medium text-accent hover:underline">
        Sign in to run your own
      </Link>
    </nav>
  );
}
