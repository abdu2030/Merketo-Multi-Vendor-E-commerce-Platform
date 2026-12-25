import type { Metadata } from "next";
import { SellerReviews } from "@/components/sellers/seller-reviews";

export const metadata: Metadata = { title: "Stall reviews" };

export default function Page() {
  return <SellerReviews />;
}
