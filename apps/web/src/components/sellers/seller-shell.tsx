"use client";

import { usePathname } from "next/navigation";
import { createContext, ReactNode, useContext, useEffect, useRef } from "react";
import { useOwnData } from "@/components/auth/use-own-data";
import { SetupNotice } from "@/components/sellers/stall-setup";
import { WorkShell } from "@/components/work/work-shell";
import { stallColor } from "@/components/ui/awning";
import { CHATS_READ_EVENT } from "@/lib/chats";
import { getSellerDashboard, SellerDashboardOverview } from "@/lib/seller-dashboard";

type SellerState = {
  error: string;
  /** Whether shoppers can visit the stall. A new one first needs a few things. Also false while we don't know yet. */
  isOpen: boolean;
  overview: SellerDashboardOverview | null;
  refresh: () => Promise<void>;
};

const SellerContext = createContext<SellerState | null>(null);

/** Loads the stall and counts what waits for its seller, for the menu and every page inside it. */
export function SellerShell({ children }: { children: ReactNode }) {
  const { data: overview, error, reload: refresh } = useOwnData(getSellerDashboard, "We couldn’t load your stall. Please try again.");
  const pathname = usePathname();
  const countedOn = useRef(pathname);
  const store = overview?.store;
  const isOpen = Boolean(overview && !overview.setup);

  useEffect(() => {
    // The menu stays while the pages change, and each page shows what is new. The counts beside it can't stay behind.
    if (countedOn.current !== pathname) {
      countedOn.current = pathname;
      void refresh();
    }
  }, [pathname, refresh]);

  useEffect(() => {
    const count = () => void refresh();
    window.addEventListener(CHATS_READ_EVENT, count);

    return () => window.removeEventListener(CHATS_READ_EVENT, count);
  }, [refresh]);

  return (
    <SellerContext.Provider value={{ error, isOpen, overview, refresh }}>
      <WorkShell
        awning={store ? stallColor(store) : "GREEN"}
        label="Your stall"
        links={[
          { href: "/dashboard/seller", label: "Today" },
          { count: overview?.waiting.orders, href: "/dashboard/seller/orders", label: "Orders" },
          { count: overview?.waiting.returns, href: "/dashboard/seller/returns", label: "Returns" },
          { count: overview?.waiting.messages, href: "/dashboard/seller/messages", label: "Messages" },
          { href: "/dashboard/seller/payouts", label: "Payouts" },
          { href: "/dashboard/seller/reviews", label: "Reviews" },
          { href: "/dashboard/seller/products", label: "Products" },
          { href: "/dashboard/seller/delivery", label: "Delivery" },
          { href: "/dashboard/seller/sale-prices", label: "Sale prices" },
          { href: "/dashboard/seller/discounts", label: "Discount codes" },
          { href: "/dashboard/seller/settings", label: "Stall settings" }
        ]}
        title={store?.name ?? "Your stall"}
        viewLink={store && isOpen ? { href: `/stalls/${store.slug}`, label: "View my stall" } : { href: "/", label: "View the shop" }}
      >
        <SetupNotice overview={overview} />
        {children}
      </WorkShell>
    </SellerContext.Provider>
  );
}

export function useSeller() {
  const seller = useContext(SellerContext);

  if (!seller) {
    throw new Error("useSeller only works inside SellerShell.");
  }

  return seller;
}
