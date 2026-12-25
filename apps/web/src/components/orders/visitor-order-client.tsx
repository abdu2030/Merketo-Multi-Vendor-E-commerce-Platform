"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BuyerOrder } from "@/components/orders/buyer-order";
import { Receipt } from "@/components/orders/receipt";
import { useAddressOffPaper } from "@/components/orders/use-address-off-paper";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Empty, Loading } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { BuyerOrderDetail, getOrder, orderWithLink } from "@/lib/orders";

/** An order that was paid for without an account, opened from the link in its emails. */
export function VisitorOrderClient({ isReceipt = false, linkKey }: { isReceipt?: boolean; linkKey: string }) {
  useAddressOffPaper();
  const access = useMemo(() => orderWithLink(linkKey), [linkKey]);
  const [order, setOrder] = useState<BuyerOrderDetail | null>(null);
  const [problem, setProblem] = useState<"" | "unknown" | "unreachable">("");

  const loadOrder = useCallback(async () => {
    setProblem("");

    try {
      setOrder(await getOrder(access));
    } catch (caught) {
      setProblem(caught instanceof ApiError && caught.status === 404 ? "unknown" : "unreachable");
    }
  }, [access]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  return (
    <ShopFrame>
      <div className="page pt-7 lg:pt-10 print:p-0">
        {order && isReceipt ? (
          <Receipt access={access} order={order} />
        ) : order ? (
          <BuyerOrder access={access} onChange={setOrder} order={order} />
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
