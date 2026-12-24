"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { BuyerOrder } from "@/components/orders/buyer-order";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Empty, Loading } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { BuyerOrderDetail, cancelVisitorOrder, getVisitorOrder } from "@/lib/orders";

/** An order that was paid for without an account, opened from the link in its emails. */
export function VisitorOrderClient({ linkKey }: { linkKey: string }) {
  const [order, setOrder] = useState<BuyerOrderDetail | null>(null);
  const [problem, setProblem] = useState<"" | "unknown" | "unreachable">("");

  const loadOrder = useCallback(async () => {
    setProblem("");

    try {
      setOrder(await getVisitorOrder(linkKey));
    } catch (caught) {
      setProblem(caught instanceof ApiError && caught.status === 404 ? "unknown" : "unreachable");
    }
  }, [linkKey]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  return (
    <ShopFrame>
      <div className="page pt-7 lg:pt-10">
        {order ? (
          <BuyerOrder onCancel={(offer) => cancelVisitorOrder(linkKey, offer)} onChange={setOrder} order={order} reload={() => getVisitorOrder(linkKey)} />
        ) : problem === "unknown" ? (
          <Empty
            action={
              <Link className="btn" href="/track">
                Send me the link again
              </Link>
            }
            isPage
            title="We couldn’t find that order"
          >
            Open the link in our email again. If you copied it, check that you have all of it.
          </Empty>
        ) : problem ? (
          <Empty
            action={
              <button className="btn" onClick={() => void loadOrder()} type="button">
                Try again
              </button>
            }
            isPage
            title="We couldn’t load your order"
          >
            Check your connection, wait a minute, then try again.
          </Empty>
        ) : (
          <Loading>Loading your order...</Loading>
        )}
      </div>
    </ShopFrame>
  );
}
