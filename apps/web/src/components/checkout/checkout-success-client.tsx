"use client";

import Link from "@/components/ui/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { ShopFrame } from "@/components/shop/shop-frame";
import { Awning } from "@/components/ui/awning";
import { ApiError } from "@/lib/api";
import { recountCart } from "@/lib/cart";
import { CheckoutStatus, getCheckoutStatus, keepDiscountCode, keepTypedDetails } from "@/lib/checkout";

const CHECK_EVERY_MS = 3000;
const MAX_CHECKS = 20;

type View = CheckoutStatus["status"] | "not_here" | "still_waiting";
type ViewText = { heading: string; text: string; action: string; href: string };

const views: Record<View, ViewText> = {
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
    text: "We’re returning your payment in full. If we need anything from you for that, we’ll email you.",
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
  not_here: {
    heading: "Look for our email about your order",
    text: "Your payment is safe, but we can’t show how it went here. If you paid without an account, our email has a link to your order.",
    action: "See your orders",
    href: "/dashboard/orders"
  }
};

/** Visitors have no list of orders to look at, so our email is where they find out. */
const visitorViews: Partial<Record<View, Partial<ViewText>>> = {
  processing: { action: "Back to the shop", href: "/" },
  still_waiting: {
    text: "You don’t need to pay again. We’ll email you as soon as your order is placed. If we can’t place it, we’ll refund you in full.",
    action: "Back to the shop",
    href: "/"
  },
  not_here: {
    text: "Your payment is safe, but this browser can’t show how it went. If you paid with an account, sign in to see your order.",
    action: "Sign in",
    href: "/login"
  }
};

export function CheckoutSuccessClient() {
  const { accessToken, isLoading, isSessionUnknown } = useAuth();
  const canCheck = !isLoading && !isSessionUnknown;
  const [result, setResult] = useState<CheckoutStatus | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [isNotHere, setIsNotHere] = useState(false);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get("session_id");

    if (!canCheck) {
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
      let isUnknown = false;
      const next = await getCheckoutStatus(accessToken, sessionId).catch((error) => {
        isUnknown = error instanceof ApiError && error.status === 404;
        return null;
      });

      if (stopped) {
        return;
      }

      setIsNotHere(isUnknown);

      // We knew about this payment before the payment page opened, so looking again won't find it.
      if (isUnknown) {
        return;
      }

      if (next) {
        setResult(next);
      }

      if (next?.order) {
        keepTypedDetails(null);
        keepDiscountCode("");
        void recountCart(accessToken);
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
  }, [accessToken, canCheck]);

  const view = getView();
  const { heading, text, action, href } = { ...views[view], ...(canCheck && !accessToken ? visitorViews[view] : undefined) };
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
          <Link className="btn" href={order ? (order.linkKey ? `/orders/${order.linkKey}` : `/dashboard/orders/${order.id}`) : href}>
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
    if (isNotHere) {
      return "not_here";
    }

    if (result && result.status !== "processing") {
      return result.status;
    }

    return gaveUp ? "still_waiting" : "processing";
  }
}
