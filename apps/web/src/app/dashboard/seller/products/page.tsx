import type { Metadata } from "next";
import { SellerProductManager } from "@/components/sellers/seller-product-manager";

export const metadata: Metadata = { title: "Stall products" };

export default function Page() {
  return <SellerProductManager />;
}
