import type { Metadata } from "next";
import { PackingSlips } from "@/components/sellers/packing-slips";

export const metadata: Metadata = { title: "Packing slips" };

export default async function Page({ searchParams }: { searchParams: Promise<{ order?: string | string[] }> }) {
  const { order } = await searchParams;

  return <PackingSlips orderId={typeof order === "string" ? order : undefined} />;
}
