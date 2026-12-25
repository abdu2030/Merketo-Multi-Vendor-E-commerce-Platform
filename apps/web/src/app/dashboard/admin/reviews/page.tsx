import type { Metadata } from "next";
import { AdminReviews } from "@/components/admin/admin-reviews";

export const metadata: Metadata = { title: "Reported reviews" };

export default function Page() {
  return <AdminReviews />;
}
