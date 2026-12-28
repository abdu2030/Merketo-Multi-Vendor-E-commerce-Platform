import type { Metadata } from "next";
import { CartPageClient } from "@/components/cart/cart-page-client";
import { unlisted } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cart", robots: unlisted };

export default function CartPage() {
  return <CartPageClient />;
}
