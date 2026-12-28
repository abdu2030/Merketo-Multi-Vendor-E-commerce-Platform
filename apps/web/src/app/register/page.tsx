import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/register-form";
import { readPlace } from "@/lib/after-sign-in";

export const metadata: Metadata = { title: "Create an account" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ to?: string | string[] }> }) {
  const { to } = await searchParams;

  return <RegisterForm backTo={readPlace(to)} />;
}
