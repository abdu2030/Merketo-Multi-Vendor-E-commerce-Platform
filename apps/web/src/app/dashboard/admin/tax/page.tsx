import type { Metadata } from "next";
import { TaxRates } from "@/components/admin/tax-rates";

export const metadata: Metadata = { title: "Tax" };

export default function Page() {
  return <TaxRates />;
}
