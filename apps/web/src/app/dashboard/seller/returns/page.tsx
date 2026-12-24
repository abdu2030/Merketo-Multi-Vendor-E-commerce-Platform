import type { Metadata } from "next";
import { SellerReturns } from "@/components/sellers/seller-returns";

export const metadata: Metadata = { title: "Stall returns" };

export default function Page() {
  return <SellerReturns />;
}
