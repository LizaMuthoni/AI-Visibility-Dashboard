import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter } from "next/font/google";
import Script from "next/script";
import AppShell from "@/components/AppShell";
import MarketingNav from "@/components/MarketingNav";
import { listCategories } from "@/lib/metrics";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Aligned Visibility",
  description: "Track how AI coding agents recommend vendors, what they read, and where your visibility is strongest or weakest.",
};

const THEME_INIT_SCRIPT = `
try {
  var t = localStorage.getItem('theme');
  if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
} catch (e) {}
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const categories = listCategories();
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body>
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <div className="flex h-screen w-screen flex-col overflow-hidden bg-bg text-ink">
          <MarketingNav />
          <Suspense fallback={<div className="min-h-0 flex-1 bg-bg" />}>
            <AppShell categories={categories}>{children}</AppShell>
          </Suspense>
        </div>
      </body>
    </html>
  );
}
