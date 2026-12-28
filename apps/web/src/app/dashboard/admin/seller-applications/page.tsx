import type { Metadata } from "next";
import { StallApplications } from "@/components/admin/stall-applications";

export const metadata: Metadata = { title: "Stall applications" };

export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string | string[] }> }) {
  return <StallApplications openId={[(await searchParams).open].flat()[0]} />;
}
