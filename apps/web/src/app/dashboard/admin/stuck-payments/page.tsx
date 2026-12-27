import type { Metadata } from "next";
import { StuckPayments } from "@/components/admin/stuck-payments";

export const metadata: Metadata = { title: "Stuck payments" };

export default function Page() {
  return <StuckPayments />;
}
