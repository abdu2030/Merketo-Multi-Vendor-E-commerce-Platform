import type { Metadata } from "next";
import { AdminToday } from "@/components/admin/admin-today";
import { groupFrom } from "@/lib/admin-work";

export const metadata: Metadata = { title: "Marketplace admin" };

export default async function Page({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  return <AdminToday show={groupFrom([(await searchParams).show].flat()[0])} />;
}
