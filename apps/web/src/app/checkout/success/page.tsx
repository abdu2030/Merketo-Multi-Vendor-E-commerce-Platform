import type { Metadata } from "next";
import { CheckoutSuccessClient } from "@/components/checkout/checkout-success-client";
import { unlisted } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your order", robots: unlisted };

export default function CheckoutSuccessPage() {
  return <CheckoutSuccessClient />;
}
