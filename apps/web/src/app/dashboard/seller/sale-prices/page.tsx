import type { Metadata } from "next";
import { SalePrices } from "@/components/sellers/sale-prices";

export const metadata: Metadata = { title: "Sale prices" };

type Props = { searchParams: Promise<{ product?: string | string[] }> };

export default async function Page({ searchParams }: Props) {
  const { product } = await searchParams;

  return <SalePrices startWith={typeof product === "string" ? product : undefined} />;
}
