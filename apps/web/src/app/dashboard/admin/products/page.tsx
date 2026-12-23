import type { Metadata } from "next";
import { ProductReview } from "@/components/admin/product-review";

export const metadata: Metadata = { title: "Products to review" };

export default function Page() {
  return <ProductReview />;
}
