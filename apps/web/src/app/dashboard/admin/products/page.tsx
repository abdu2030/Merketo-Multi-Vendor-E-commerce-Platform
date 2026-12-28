import type { Metadata } from "next";
import { ProductReview } from "@/components/admin/product-review";

export const metadata: Metadata = { title: "Products to review" };

export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string | string[] }> }) {
  return <ProductReview openId={[(await searchParams).open].flat()[0]} />;
}
