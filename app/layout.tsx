import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter, Poppins, IBM_Plex_Mono } from "next/font/google";
import Script from "next/script";
import AppShell from "@/components/AppShell";
import { listCategories } from "@/lib/metrics";
import { getSession } from "@/lib/auth/session";
import { cookies } from "next/headers";
import { GROUP_COOKIE, pickGroup } from "@/lib/agentGroup";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-heading",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AgentSq",
  description: "Track which vendors AI coding agents install, what they read, and where your visibility is strongest or weakest.",
  icons: {
    icon: [
      { url: "/icons/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon.ico", sizes: "any" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  manifest: "/icons/site.webmanifest",
};

const THEME_INIT_SCRIPT = `
try {
  var t = localStorage.getItem('theme');
  if (t === 'dark') {
    document.documentElement.classList.add('dark');
  }
} catch (e) {}
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [categories, session, cookieStore] = await Promise.all([listCategories(), getSession(), cookies()]);
  const group = pickGroup(cookieStore.get(GROUP_COOKIE)?.value, session);
  return (
    <html lang="en" className={`${inter.variable} ${poppins.variable} ${plexMono.variable}`} suppressHydrationWarning>
      <body>
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <div className="flex h-screen w-screen flex-col overflow-hidden bg-bg text-ink">
          <Suspense fallback={<div className="min-h-0 flex-1 bg-bg" />}>
            <AppShell categories={session ? categories : []} session={session} group={group}>{children}</AppShell>
          </Suspense>
        </div>
      </body>
    </html>
  );
}
