"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { WorkShell } from "@/components/work/work-shell";
import { stallColor } from "@/components/ui/awning";
import { messageFrom } from "@/lib/format";
import { getSellerDashboard, SellerDashboardOverview } from "@/lib/seller-dashboard";
import { getSellerReturns, OrderReturn, SellerReturns } from "@/lib/returns";
import { getSellerOrders, SellerOrderItem, SellerOrdersResponse } from "@/lib/seller-orders";

type SellerState = {
  error: string;
  isLoading: boolean;
  orders: SellerOrdersResponse | null;
  overview: SellerDashboardOverview | null;
  refresh: () => Promise<void>;
  returns: SellerReturns | null;
  toSend: SellerOrderItem[];
};

const SellerContext = createContext<SellerState | null>(null);

/** Loads the stall, its orders and its returns once, for the menu and every page inside it. */
export function SellerShell({ children }: { children: ReactNode }) {
  const { accessToken } = useAuth();
  const [overview, setOverview] = useState<SellerDashboardOverview | null>(null);
  const [orders, setOrders] = useState<SellerOrdersResponse | null>(null);
  const [returns, setReturns] = useState<SellerReturns | null>(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      const [nextOverview, nextOrders, nextReturns] = await Promise.all([getSellerDashboard(accessToken), getSellerOrders(accessToken), getSellerReturns(accessToken)]);
      setOverview(nextOverview);
      setOrders(nextOrders);
      setReturns(nextReturns);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your stall. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const store = overview?.store;
  const toSend = orders?.items.filter(needsSending).sort((a, b) => dueDay(a).localeCompare(dueDay(b))) ?? [];

  return (
    <SellerContext.Provider value={{ error, isLoading, orders, overview, refresh, returns, toSend }}>
      <WorkShell
        awning={store ? stallColor(store.slug) : "green"}
        label="Your stall"
        links={[
          { href: "/dashboard/seller", label: "Today" },
          { count: toSend.length, href: "/dashboard/seller/orders", label: "Orders" },
          { count: returns?.returns.filter(needsAnswer).length, href: "/dashboard/seller/returns", label: "Returns" },
          { href: "/dashboard/seller/reviews", label: "Reviews" },
          { href: "/dashboard/seller/products", label: "Products" },
          { href: "/dashboard/seller/delivery", label: "Delivery" },
          { href: "/dashboard/seller/discounts", label: "Discount codes" },
          { href: "/dashboard/seller/settings", label: "Stall settings" }
        ]}
        title={store?.name ?? "Your stall"}
        viewLink={store ? { href: `/stalls/${store.slug}`, label: "View my stall" } : { href: "/", label: "View the shop" }}
      >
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

/** The most urgent orders come first. One without a promised day has been waiting since it was paid. */
function dueDay({ delivery, order }: SellerOrderItem) {
  return delivery?.sendBy ?? order.placedAt.slice(0, 10);
}

/** The buyer waits for an answer, or for the money. */
export const needsAnswer = ({ status }: OrderReturn) => status === "ASKED" || status === "SENT";

export function needsSending(item: SellerOrderItem) {
  return item.sellerFulfillmentStatus === "PAID" || item.sellerFulfillmentStatus === "PROCESSING";
}
