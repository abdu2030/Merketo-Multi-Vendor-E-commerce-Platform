import type { Metadata } from "next";
import { SellerProducts } from "@/components/sellers/seller-products";

export const metadata: Metadata = { title: "Stall products" };

export default function Page() {
  return <SellerProducts />;
}
