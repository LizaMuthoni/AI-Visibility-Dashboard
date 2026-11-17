// The one category anyone can browse without signing in, and which report
// pages expose it. Everything else stays behind sign-in (see middleware.ts).
export const PUBLIC_SAMPLE_CATEGORY = "cloudinary";

const PUBLIC_SAMPLE_PAGE_ROOTS = ["/overview", "/sources", "/prompts", "/competitors", "/pages", "/fixes", "/sessions"];

export const PUBLIC_SAMPLE_NAV = [
  { label: "Overview", href: "/overview" },
  { label: "Competitors", href: "/competitors" },
  { label: "Sources", href: "/sources" },
  { label: "Prompts", href: "/prompts" },
  { label: "Fix list", href: "/fixes" },
  { label: "Sessions", href: "/sessions" },
];

export function isPublicSamplePath(pathname: string): boolean {
  return PUBLIC_SAMPLE_PAGE_ROOTS.some((root) => pathname === root || pathname.startsWith(`${root}/`));
}
