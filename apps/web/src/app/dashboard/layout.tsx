import type { Metadata } from "next";
import { ReactNode } from "react";
import { ProtectedDashboardLayout } from "@/components/auth/protected-dashboard-layout";
import { unlisted } from "@/lib/site";

export const metadata: Metadata = { robots: unlisted };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <ProtectedDashboardLayout>{children}</ProtectedDashboardLayout>;
}
