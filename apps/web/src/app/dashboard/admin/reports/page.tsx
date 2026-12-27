import type { Metadata } from "next";
import { Reports } from "@/components/admin/reports";

export const metadata: Metadata = { title: "Reports" };

type Params = { from?: string | string[]; period?: string | string[]; to?: string | string[] };

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const read = (name: keyof Params) => [params[name]].flat()[0];

  return <Reports from={read("from")} period={read("period")} to={read("to")} />;
}
