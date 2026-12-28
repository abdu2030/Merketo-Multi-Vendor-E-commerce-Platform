import type { Metadata } from "next";
import { DeliveryPrices } from "@/components/sellers/delivery-prices";

export const metadata: Metadata = { title: "Delivery" };

export default function Page() {
  return <DeliveryPrices />;
}
