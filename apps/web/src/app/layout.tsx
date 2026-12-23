import "./globals.css";
import type { Metadata } from "next";
import { Familjen_Grotesk, Hanken_Grotesk } from "next/font/google";
import { AuthProvider } from "@/components/auth/auth-provider";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { BRAND } from "@/lib/brand";

// Next.js keeps a copy of both fonts on this site, so browsers never ask Google for them.
const display = Familjen_Grotesk({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const text = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-text", display: "swap" });

export const metadata: Metadata = {
  title: { default: `${BRAND} | Everything here has a maker`, template: `%s | ${BRAND}` },
  description: "Ceramics, textiles, fashion and everyday goods, sent by the independent stalls that make and choose them.",
  icons: { icon: "/favicon.svg" }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html className={`${display.variable} ${text.variable}`} lang="en">
      <body>
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
