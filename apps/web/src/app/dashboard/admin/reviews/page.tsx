import type { Metadata } from "next";
import { AdminReviews } from "@/components/admin/admin-reviews";

export const metadata: Metadata = { title: "Reported reviews" };

export default async function Page({ searchParams }: { searchParams: Promise<{ only?: string | string[] }> }) {
  return <AdminReviews only={[(await searchParams).only].flat()[0]} />;
}
