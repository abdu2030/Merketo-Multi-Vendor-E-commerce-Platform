import type { Metadata } from "next";
import { CheckoutPageClient } from "@/components/checkout/checkout-page-client";
import { unlisted } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Checkout", robots: unlisted };

export default function CheckoutPage() {
  return <CheckoutPageClient />;
}
