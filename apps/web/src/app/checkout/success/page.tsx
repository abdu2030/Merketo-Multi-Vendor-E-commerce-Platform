import type { Metadata } from "next";
import { CheckoutSuccessClient } from "@/components/checkout/checkout-success-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your order" };

export default function CheckoutSuccessPage() {
  return <CheckoutSuccessClient />;
}
