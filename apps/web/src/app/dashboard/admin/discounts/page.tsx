import type { Metadata } from "next";
import { DiscountCodes } from "@/components/discounts/discount-codes";

export const metadata: Metadata = { title: "Discount codes" };

export default function Page() {
  return <DiscountCodes owner="marketplace" />;
}
