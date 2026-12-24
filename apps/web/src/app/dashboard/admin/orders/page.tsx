import type { Metadata } from "next";
import { AdminOrders } from "@/components/admin/admin-orders";

export const metadata: Metadata = { title: "Orders" };

type Query = Record<string, string | string[] | undefined>;

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  // An address can hold the same name twice.
  const read = (name: string) => [query[name]].flat()[0] || undefined;

  return <AdminOrders page={read("page")} refunds={read("refunds")} returns={read("returns")} search={read("search")} status={read("status")} />;
}
