"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { OrderRow } from "@/components/orders/order-row";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { messageFrom } from "@/lib/format";
import { BuyerOrderSummary, getBuyerOrders } from "@/lib/orders";

export function OrderHistoryClient() {
  const { accessToken, isLoading: authLoading } = useAuth();
  const [orders, setOrders] = useState<BuyerOrderSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!accessToken) {
      setOrders([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await getBuyerOrders(accessToken);
      setOrders(result.orders);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your orders. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (!authLoading) {
      void loadOrders();
    }
  }, [authLoading, loadOrders]);

  return (
    <>
      <PageHead title="Your orders" />
      {authLoading || isLoading ? (
        <Loading>Loading your orders...</Loading>
      ) : error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void loadOrders()} type="button">
            Try again
          </button>
        </Notice>
      ) : orders.length ? (
        <ul className="mt-6 border-b border-line">
          {orders.map((order) => (
            <OrderRow key={order.id} order={order} />
          ))}
        </ul>
      ) : (
        <div className="mt-6">
          <Empty
            action={
              <Link className="btn" href="/products?sort=newest">
                Shop new in
              </Link>
            }
            title="No orders yet"
          >
            Once you buy something, you can follow every parcel from here.
          </Empty>
        </div>
      )}
    </>
  );
}
