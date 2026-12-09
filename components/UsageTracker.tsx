"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Tells /api/usage which page a signed-in person opened (IMP-12). Renders nothing. */
export default function UsageTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const category = searchParams.get("category");
  useEffect(() => {
    if (!pathname) return;
    fetch("/api/usage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname, category }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname, category]);
  return null;
}
