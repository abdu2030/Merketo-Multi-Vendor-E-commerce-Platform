import type { Metadata } from "next";
import { SignInForm } from "@/components/auth/sign-in-form";
import { readPlace } from "@/lib/after-sign-in";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ to?: string | string[] }> }) {
  const { to } = await searchParams;

  return <SignInForm backTo={readPlace(to)} />;
}
