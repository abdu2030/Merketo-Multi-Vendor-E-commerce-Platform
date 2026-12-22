import type { Metadata } from "next";
import { PasswordResetClient } from "@/components/auth/password-reset-client";

// The address holds a one-time token, so it must not be passed on to other sites.
export const metadata: Metadata = { title: "Reset your password | Marketo", referrer: "no-referrer" };

export default async function PasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;

  return <PasswordResetClient token={typeof token === "string" ? token : ""} />;
}
