import type { Metadata } from "next";
import { StockList } from "@/components/sellers/stock-list";

export const metadata: Metadata = { title: "Stall stock" };

export default function Page() {
  return <StockList />;
}
