"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { OrderRow } from "@/components/orders/order-row";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import type { AuthUser } from "@/lib/auth";
import { messageFrom } from "@/lib/format";
import { BuyerOrderSummary, getBuyerOrders } from "@/lib/orders";

const LATEST_ORDERS = 3;

export function AccountOverview() {
  const { accessToken, user } = useAuth();
  const [orders, setOrders] = useState<BuyerOrderSummary[] | null>(null);
  const [error, setError] = useState("");

  const loadOrders = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      setOrders((await getBuyerOrders(accessToken)).orders);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load your orders. Please try again."));
    }
  }, [accessToken]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const next = nextStepFor(user?.role);

  return (
    <>
      <PageHead title={`Hello, ${user?.fullName.split(" ")[0] ?? "there"}`} />

      <section className="mt-8 lg:mt-10">
        <div className="mb-3 flex items-end justify-between gap-6">
          <h2 className="text-2xl">Latest orders</h2>
          {orders?.length ? (
            <Link className="link text-sm" href="/dashboard/orders">
              See all {orders.length > LATEST_ORDERS ? orders.length : null} orders
            </Link>
          ) : null}
        </div>
        {error ? (
          <Notice>
            {error}{" "}
            <button className="link" onClick={() => void loadOrders()} type="button">
              Try again
            </button>
          </Notice>
        ) : !orders ? (
          <Loading>Loading your orders...</Loading>
        ) : orders.length ? (
          <ul className="border-b border-line">
            {orders.slice(0, LATEST_ORDERS).map((order) => (
              <OrderRow key={order.id} order={order} />
            ))}
          </ul>
        ) : (
          <div className="border-y border-line py-8">
            <p>You haven’t ordered anything yet.</p>
            <Link className="btn mt-5" href="/products?sort=newest">
              Shop new in
            </Link>
          </div>
        )}
      </section>

      {next ? (
        <section className="on-dark mt-10 flex flex-wrap items-end justify-between gap-6 bg-green p-6 text-paper lg:mt-14 lg:p-8">
          <div>
            <h2 className="max-w-[420px] text-3xl">{next.title}</h2>
            <p className="mt-2 max-w-md">{next.text}</p>
          </div>
          <Link className="btn btn-marigold" href={next.href}>
            {next.action}
          </Link>
        </section>
      ) : null}
    </>
  );
}

/** Buyers see the invitation to sell at the bottom of every page already. */
function nextStepFor(role?: AuthUser["role"]) {
  if (role === "SELLER") {
    return { action: "Go to your stall", href: "/dashboard/seller", text: "See what needs doing first.", title: "Run your stall" };
  }

  if (role === "ADMIN") {
    return { action: "Open admin", href: "/dashboard/admin", text: "Applications and new products are waiting there.", title: "Run the marketplace" };
  }

  if (role === "SUPPORT") {
    return { action: "See the orders", href: "/dashboard/admin/orders", text: "Look up an order, or read what someone reported.", title: "Help buyers" };
  }

  if (role === "PENDING_SELLER") {
    return {
      action: "Check your application",
      href: "/dashboard/seller/status",
      text: "We’ll tell you as soon as we’ve decided.",
      title: "We’re reading your application"
    };
  }

  return null;
}
