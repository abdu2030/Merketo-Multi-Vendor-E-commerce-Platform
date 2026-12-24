import type { Metadata } from "next";
import { AdminOrder } from "@/components/admin/admin-order";

export const metadata: Metadata = { title: "Order" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <AdminOrder orderId={(await params).id} />;
}
