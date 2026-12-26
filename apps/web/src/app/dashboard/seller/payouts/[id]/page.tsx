import type { Metadata } from "next";
import { PayoutStatement } from "@/components/sellers/payout-statement";

export const metadata: Metadata = { title: "A payout" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PayoutStatement id={(await params).id} />;
}
