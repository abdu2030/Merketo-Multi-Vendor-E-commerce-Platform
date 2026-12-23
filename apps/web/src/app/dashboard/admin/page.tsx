import type { Metadata } from "next";
import { AdminToday } from "@/components/admin/admin-today";

export const metadata: Metadata = { title: "Marketplace admin" };

export default function Page() {
  return <AdminToday />;
}
