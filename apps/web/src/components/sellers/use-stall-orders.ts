"use client";

import { useCallback } from "react";
import { useOwnData } from "@/components/auth/use-own-data";
import { useSeller } from "@/components/sellers/seller-shell";
import { getSellerReturns } from "@/lib/returns";
import { getSellerOrders, SellerOrderItem } from "@/lib/seller-orders";

const PROBLEM = "We couldn’t load your orders. Please try again.";

/** Every order and return of the stall, for the pages that work through them. */
export function useStallOrders() {
  const { refresh: countAgain } = useSeller();
  const { change: changeOrders, data: orders, reload: reloadOrders, ...ofOrders } = useOwnData(getSellerOrders, PROBLEM);
  const { data: returns, reload: reloadReturns, ...ofReturns } = useOwnData(getSellerReturns, PROBLEM);

  /** The menu counts what is left to do, so that changes too. */
  const refresh = useCallback(async () => {
    await Promise.all([reloadOrders(), reloadReturns(), countAgain()]);
  }, [countAgain, reloadOrders, reloadReturns]);

  /** Shows what was just saved, before the newest list is there. */
  const showSaved = (saved: SellerOrderItem[]) => changeOrders((current) => current && { ...current, items: current.items.map((item) => saved.find(({ id }) => id === item.id) ?? item) });

  return { error: ofOrders.error || ofReturns.error, isLoading: ofOrders.isLoading || ofReturns.isLoading, orders, refresh, returns, showSaved };
}
