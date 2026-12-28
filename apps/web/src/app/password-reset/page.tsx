import type { Metadata } from "next";
import { PasswordResetClient } from "@/components/auth/password-reset-client";
import { unlisted } from "@/lib/site";

// The address holds a one-time token, so it must not be passed on to other sites.
export const metadata: Metadata = { title: "Reset your password", referrer: "no-referrer", robots: unlisted };

export default async function PasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;

  return <PasswordResetClient token={typeof token === "string" ? token : ""} />;
}
