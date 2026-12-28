"use client";

import { usePathname } from "next/navigation";
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { WorkLink, WorkShell } from "@/components/work/work-shell";
import { AdminDashboardStats, getAdminDashboardStats } from "@/lib/admin-dashboard";
import { messageFrom } from "@/lib/format";

type AdminState = { error: string; isLoading: boolean; refresh: () => Promise<void>; stats: AdminDashboardStats | null };

const AdminContext = createContext<AdminState | null>(null);

/** Support staff look things up, and get no numbers about what waits for a decision. */
const supportLinks: WorkLink[] = [
  { href: "/dashboard/admin/orders", label: "Orders" },
  { href: "/dashboard/admin/messages", label: "Messages" }
];

/** Loads the marketplace's numbers, for the menu and the front page. */
export function AdminShell({ children }: { children: ReactNode }) {
  const { accessToken, user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const pathname = usePathname();
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!accessToken || !isAdmin) {
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      setStats(await getAdminDashboardStats(accessToken));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the numbers. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, isAdmin]);

  useEffect(() => {
    // The menu stays while the pages change, and each page shows what is new. The counts beside it can't stay behind.
    void refresh();
  }, [pathname, refresh]);

  return (
    <AdminContext.Provider value={{ error, isLoading, refresh, stats }}>
      <WorkShell
        awning="INK"
        label={isAdmin ? "Marketplace" : "Support"}
        links={isAdmin ? [
          { href: "/dashboard/admin", label: "Today" },
          { count: stats ? stats.stuckRefunds + stats.waitingReturns : undefined, href: "/dashboard/admin/orders", label: "Orders" },
          { count: stats?.unsentPayouts, href: "/dashboard/admin/payouts", label: "Payouts" },
          { count: stats?.pendingApprovals.sellerApplications, href: "/dashboard/admin/seller-applications", label: "Stall applications" },
          { count: stats?.pendingApprovals.products, href: "/dashboard/admin/products", label: "Products to review" },
          { count: stats?.reportedReviews, href: "/dashboard/admin/reviews", label: "Reviews" },
          { count: stats?.reportedChats, href: "/dashboard/admin/messages", label: "Messages" },
          // These hardly ever happen, so most days there is nothing to see.
          ...(stats?.stuckPayments ? [{ count: stats.stuckPayments, href: "/dashboard/admin/stuck-payments", label: "Stuck payments" }] : []),
          ...(stats?.problems ? [{ count: stats.problems, href: "/dashboard/admin/problems", label: "Problems" }] : []),
          { href: "/dashboard/admin/reports", label: "Reports" },
          { href: "/dashboard/admin/categories", label: "Categories" },
          { href: "/dashboard/admin/discounts", label: "Discount codes" },
          { href: "/dashboard/admin/fees", label: "Fees" },
          { href: "/dashboard/admin/tax", label: "Tax" },
          { href: "/dashboard/admin/home", label: "Home page" },
          { href: "/dashboard/admin/team", label: "Team" }
        ] : supportLinks}
        title={isAdmin ? "Marketplace" : "Support"}
        viewLink={{ href: "/", label: "View the shop" }}
      >
        {children}
      </WorkShell>
    </AdminContext.Provider>
  );
}

export function useAdmin() {
  const admin = useContext(AdminContext);

  if (!admin) {
    throw new Error("useAdmin only works inside AdminShell.");
  }

  return admin;
}
