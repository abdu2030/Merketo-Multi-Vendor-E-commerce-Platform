import type { Metadata } from "next";
import { SellerApplicationForm } from "@/components/sellers/seller-application-form";

export const metadata: Metadata = { title: "Open a stall" };

export default function Page() {
  return <SellerApplicationForm />;
}
