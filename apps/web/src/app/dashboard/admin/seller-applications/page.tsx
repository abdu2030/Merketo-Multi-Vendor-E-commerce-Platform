import type { Metadata } from "next";
import { StallApplications } from "@/components/admin/stall-applications";

export const metadata: Metadata = { title: "Stall applications" };

export default function Page() {
  return <StallApplications />;
}
