import type { Metadata } from "next";
import { VisitorOrderClient } from "@/components/orders/visitor-order-client";
import { unlisted } from "@/lib/site";

export const dynamic = "force-dynamic";
// Whoever has this address can see the order, so it must not be passed on to other sites.
export const metadata: Metadata = { title: "Receipt", referrer: "no-referrer", robots: unlisted };

export default async function VisitorReceiptPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;

  return <VisitorOrderClient isReceipt linkKey={key} />;
}
