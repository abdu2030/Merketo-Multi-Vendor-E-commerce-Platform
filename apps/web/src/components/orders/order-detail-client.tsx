"use client";

import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { BuyerOrder } from "@/components/orders/buyer-order";
import { ProductReviewsPanel } from "@/components/reviews/product-reviews-panel";
import { Empty, Loading } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { BuyerOrderDetail, cancelBuyerOrder, getBuyerOrder } from "@/lib/orders";

export function OrderDetailClient({ orderId }: { orderId: string }) {
  const { accessToken, isLoading: authLoading } = useAuth();
  const [order, setOrder] = useState<BuyerOrderDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!accessToken) {
      setOrder(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      setOrder(await getBuyerOrder(accessToken, orderId));
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 404
          ? "Check the link, or find it in your orders."
          : "Check your connection, wait a minute, then try again."
      );
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, orderId]);

  useEffect(() => {
    if (!authLoading) {
      void loadOrder();
    }
  }, [authLoading, loadOrder]);

  if (authLoading || isLoading) {
    return <Loading>Loading your order...</Loading>;
  }

  if (error || !order) {
    return (
      <Empty
        action={
          <>
            <button className="btn" onClick={() => void loadOrder()} type="button">
              Try again
            </button>
            <Link className="link" href="/dashboard/orders">
              See your orders
            </Link>
          </>
        }
        isPage
        title="We couldn’t find that order"
      >
        {error}
      </Empty>
    );
  }

  return (
    <>
      <Link className="mb-2 inline-block py-1 text-sm text-muted underline underline-offset-4 hover:text-ink" href="/dashboard/orders">
        Your orders
      </Link>
      <BuyerOrder
        onCancel={(offer) => cancelBuyerOrder(accessToken!, orderId, offer)}
        onChange={setOrder}
        order={order}
        reload={() => getBuyerOrder(accessToken!, orderId)}
        renderBelowItem={(item) =>
          ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(item.sellerFulfillmentStatus) ? (
            <div className="mt-4">
              <ProductReviewsPanel compact productId={item.productId} productTitle={item.productTitle} showList={false} />
            </div>
          ) : null
        }
      />
    </>
  );
}
