import type { Metadata } from "next";
import { SellerPayouts } from "@/components/sellers/seller-payouts";

export const metadata: Metadata = { title: "Payouts" };

export default function Page() {
  return <SellerPayouts />;
}
