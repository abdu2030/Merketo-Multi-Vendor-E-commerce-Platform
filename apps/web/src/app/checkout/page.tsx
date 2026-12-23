import type { Metadata } from "next";
import { CheckoutPageClient } from "@/components/checkout/checkout-page-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Checkout" };

export default function CheckoutPage() {
  return <CheckoutPageClient />;
}
