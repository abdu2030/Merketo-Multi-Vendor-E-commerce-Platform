import type { Metadata } from "next";
import { SellerToday } from "@/components/sellers/seller-today";

export const metadata: Metadata = { title: "Your stall" };

export default function Page() {
  return <SellerToday />;
}
