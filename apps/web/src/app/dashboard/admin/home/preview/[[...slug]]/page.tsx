import type { Metadata } from "next";
import { HomePreview } from "@/components/admin/home/home-preview";

export const metadata: Metadata = { title: "Preview" };

export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  return <HomePreview slug={(await params).slug?.[0]} />;
}
