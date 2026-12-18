import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter, Poppins, IBM_Plex_Mono } from "next/font/google";
import Script from "next/script";
import AppShell from "@/components/AppShell";
import ViewAsBanner from "@/components/ViewAsBanner";
import { reportCategories } from "@/lib/metrics";
import { getSession } from "@/lib/auth/session";
import { cookies } from "next/headers";
import { GROUP_COOKIE, pickGroup } from "@/lib/agentGroup";
import { featuresFor } from "@/lib/clientFeaturesServer";
import { getEnv } from "@/lib/env";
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

// Same headline, description and share image as agentsq.co, so a link to
// the app shared on Slack or LinkedIn shows a preview. og-image.png skips
// the sign-in check (middleware.ts matcher), so link previewers can load it.
const SHARE_TITLE = "AgentSq · Coding agents can name you, but do they install you?";
const SHARE_DESCRIPTION = "AgentSq makes sure autonomous coding agents install your product for the scenarios that matter. See what they choose, why, and what to change so they choose you.";
const SHARE_IMAGE = { url: "/og-image.png", width: 1200, height: 630, alt: "AgentSq: Coding agents can name you, but do they install you?" };

export const metadata: Metadata = {
  metadataBase: new URL(getEnv("APP_URL") || "https://app.agentsq.co"),
  title: "AgentSq",
  description: SHARE_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "AgentSq",
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
    images: [SHARE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
    images: [SHARE_IMAGE.url],
  },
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

// Apollo website visitor tracker (AN-01, requested by Andy on 6 Dec), on both the website and the app.
const APOLLO_TRACKER_SCRIPT = `
function initApollo(){var n=Math.random().toString(36).substring(7),o=document.createElement("script");
o.src="https://assets.apollo.io/micro/website-tracker/tracker.iife.js?nocache="+n,o.async=!0,o.defer=!0,
o.onload=function(){window.trackingFunctions.onLoad({appId:"6abcd645520f200018e67e6e"})},
document.head.appendChild(o)}initApollo();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Feature switches depend on the viewer, not on the category list.
  const viewer = getSession();
  const [categories, session, cookieStore, features] = await Promise.all([
    reportCategories(), viewer, cookies(), viewer.then(featuresFor),
  ]);
  const group = pickGroup(cookieStore.get(GROUP_COOKIE)?.value, session, features.ai_models);
  return (
    <html lang="en" className={`${inter.variable} ${poppins.variable} ${plexMono.variable}`} suppressHydrationWarning>
      <body>
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <Script id="apollo-tracker" strategy="afterInteractive">
          {APOLLO_TRACKER_SCRIPT}
        </Script>
        <div className="flex h-screen w-screen flex-col overflow-hidden bg-bg text-ink">
          {session?.viewingAs && <ViewAsBanner brand={categories.find((c) => c.slug === session.category)?.brand ?? session.category ?? "a client"} />}
          <Suspense fallback={<div className="min-h-0 flex-1 bg-bg" />}>
            <AppShell categories={session ? categories : []} session={session} group={group} features={features}>
              {children}
            </AppShell>
          </Suspense>
        </div>
      </body>
    </html>
  );
}
