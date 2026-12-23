import type { Metadata } from "next";
import { OrderHistoryClient } from "@/components/orders/order-history-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your orders" };

export default function OrdersPage() {
  return <OrderHistoryClient />;
}
