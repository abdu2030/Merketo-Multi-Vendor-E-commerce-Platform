import "./globals.css";
import type { Metadata } from "next";
import { Familjen_Grotesk, Hanken_Grotesk } from "next/font/google";
import { preconnect } from "react-dom";
import { AuthProvider } from "@/components/auth/auth-provider";
import { SavedProvider } from "@/components/saved/saved-provider";
import { CountVisit } from "@/components/shop/count-visit";
import { KeepFocus } from "@/components/ui/keep-focus";
import { WatchPage } from "@/components/ui/watch-page";
import { API_URL } from "@/lib/api";
import "@/lib/visitor-server";
import { BRAND } from "@/lib/brand";
import { describePage, HOME_DESCRIPTION, HOME_TITLE, SITE_URL } from "@/lib/site";

// Next.js keeps a copy of both fonts on this site, so browsers never ask Google for them.
const display = Familjen_Grotesk({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const text = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-text", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: HOME_TITLE, template: `%s | ${BRAND}` },
  description: HOME_DESCRIPTION,
  openGraph: describePage({ title: HOME_TITLE, path: "/" }).openGraph,
  twitter: { card: "summary_large_image" },
  // The old shop had its icon at the same address, and browsers remember icons for a long time.
  icons: { icon: "/favicon.svg?v=2" }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Every page asks the API who is signed in as soon as its code runs, so let browsers get the connection ready before.
  preconnect(API_URL, { crossOrigin: "use-credentials" });

  return (
    <html className={`${display.variable} ${text.variable}`} lang="en">
      <body>
        <KeepFocus />
        <WatchPage />
        <AuthProvider>
          <CountVisit />
          <SavedProvider>{children}</SavedProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
