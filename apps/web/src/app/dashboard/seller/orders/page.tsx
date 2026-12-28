import type { Metadata } from "next";
import { SellerOrders } from "@/components/sellers/seller-orders";

export const metadata: Metadata = { title: "Stall orders" };

export default function Page() {
  return <SellerOrders />;
}
