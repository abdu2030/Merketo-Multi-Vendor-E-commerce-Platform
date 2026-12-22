import type { Metadata } from "next";
import { VerifyEmailClient } from "@/components/auth/verify-email-client";

// The address holds a one-time token, so it must not be passed on to other sites.
export const metadata: Metadata = { title: "Confirm your email | Marketo", referrer: "no-referrer" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;

  return <VerifyEmailClient token={typeof token === "string" ? token : ""} />;
}
