import type { Metadata } from "next";
import { SellerApplicationStatus } from "@/components/sellers/seller-application-status";

export const metadata: Metadata = { title: "Your application" };

export default function Page() {
  return <SellerApplicationStatus />;
}
