import type { Metadata } from "next";
import { SellerProductManager } from "@/components/sellers/seller-product-manager";

export const metadata: Metadata = { title: "Edit a product" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <SellerProductManager productId={(await params).id} />;
}
