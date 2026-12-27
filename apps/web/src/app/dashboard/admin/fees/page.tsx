import type { Metadata } from "next";
import { FeeSettings } from "@/components/admin/fee-settings";

export const metadata: Metadata = { title: "Fees" };

export default function Page() {
  return <FeeSettings />;
}
