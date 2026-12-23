"use client";

import Link from "@/components/ui/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Awning } from "@/components/ui/awning";
import { CheckoutStatus, getCheckoutStatus } from "@/lib/checkout";

const CHECK_EVERY_MS = 3000;
const MAX_CHECKS = 20;

type View = CheckoutStatus["status"] | "signed_out" | "still_waiting";

const views: Record<View, { heading: string; text: string; action: string; href: string }> = {
  processing: {
    heading: "Confirming your payment",
    text: "This usually takes a few seconds. You can leave this page, and we’ll email you when your order is placed.",
    action: "See your orders",
    href: "/dashboard/orders"
  },
  still_waiting: {
    heading: "Your payment is still being confirmed",
    text: "You don’t need to pay again. Check your orders in a few minutes. If we can’t place the order, we’ll refund you in full.",
    action: "See your orders",
    href: "/dashboard/orders"
  },
  ordered: {
    heading: "Your order is placed",
    text: "Thank you. We’re sending you a confirmation by email.",
    action: "View order",
    href: "/dashboard/orders"
  },
  refunding: {
    heading: "We couldn’t complete your order",
    text: "We’re returning your payment in full, and we’ll email you when the refund has been sent.",
    action: "Back to your cart",
    href: "/cart"
  },
  refunded: {
    heading: "We couldn’t complete your order",
    text: "Your payment was refunded in full. Banks usually take 5 to 10 business days to show it.",
    action: "Back to your cart",
    href: "/cart"
  },
  not_paid: {
    heading: "Your payment didn’t go through",
    text: "No order was placed. Your cart is still saved, so you can try again.",
    action: "Back to your cart",
    href: "/cart"
  },
  signed_out: {
    heading: "Sign in to see your order",
    text: "Your payment is safe. Sign in with the account you used at checkout to see how it went.",
    action: "Sign in",
    href: "/login"
  }
};

export function CheckoutSuccessClient() {
  const { accessToken, isLoading, isSessionUnknown } = useAuth();
  const [result, setResult] = useState<CheckoutStatus | null>(null);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get("session_id");

    if (isLoading || !accessToken) {
      return;
    }

    if (!sessionId) {
      setGaveUp(true);
      return;
    }

    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    const check = async (attempt: number) => {
      // A failed check is only a missed look at the result. The next one can still find it.
      const next = await getCheckoutStatus(accessToken, sessionId).catch(() => null);

      if (stopped) {
        return;
      }

      if (next) {
        setResult(next);
      }

      if (next && next.status !== "processing" && next.status !== "refunding") {
        return;
      }

      if (attempt >= MAX_CHECKS) {
        setGaveUp(true);
        return;
      }

      timer = setTimeout(() => void check(attempt + 1), CHECK_EVERY_MS);
    };

    void check(1);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [accessToken, isLoading]);

  const view = getView();
  const { heading, text, action, href } = views[view];
  const order = result?.order;

  if (isSessionUnknown) {
    return (
      <ShopFrame>
        <SessionRetryCard lead="Your payment is safe." title="We couldn’t check your order" />
      </ShopFrame>
    );
  }

  return (
    <ShopFrame>
      <Awning />
      <div className="page max-w-3xl py-12 lg:py-20">
        <div aria-live="polite">
          <h1 className="text-4xl lg:text-6xl">{heading}</h1>
          <p className="mt-5 text-lg">{text}</p>
          {order ? <p className="mt-5 font-semibold">Order {order.orderNumber}</p> : null}
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <Link className="btn" href={order ? `/dashboard/orders/${order.id}` : href}>
            {action}
          </Link>
          <Link className="link" href="/products">
            Keep shopping
          </Link>
        </div>
      </div>
    </ShopFrame>
  );

  function getView(): View {
    if (!isLoading && !accessToken) {
      return "signed_out";
    }

    if (result && result.status !== "processing") {
      return result.status;
    }

    return gaveUp ? "still_waiting" : "processing";
  }
}
