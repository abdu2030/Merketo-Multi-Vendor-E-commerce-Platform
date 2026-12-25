import type { Metadata } from "next";
import { ProductEditor } from "@/components/sellers/product-editor";

export const metadata: Metadata = { title: "Edit a product" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ProductEditor productId={(await params).id} />;
}
