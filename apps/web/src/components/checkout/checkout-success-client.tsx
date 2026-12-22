"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { SessionRetryCard } from "@/components/auth/session-retry";
import { AlertCircle, ArrowRight, CheckCircle, RefreshCw } from "@/components/imported/design-icons";
import { MarketplaceHeader } from "@/components/marketplace/marketplace-header";
import { CheckoutStatus, getCheckoutStatus } from "@/lib/checkout";

const CHECK_EVERY_MS = 3000;
const MAX_CHECKS = 20;

type View = CheckoutStatus["status"] | "signed_out" | "still_waiting";

const views: Record<View, { heading: string; text: string; action: string; href: string }> = {
  processing: {
    heading: "Confirming your payment",
    text: "This usually takes a few seconds. You can leave this page, and we will email you when your order is placed.",
    action: "See your orders",
    href: "/dashboard/orders"
  },
  still_waiting: {
    heading: "Your payment is still being confirmed",
    text: "You don’t need to pay again. Check your orders in a few minutes. If we can’t place the order, we will refund you in full.",
    action: "See your orders",
    href: "/dashboard/orders"
  },
  ordered: {
    heading: "Your order is placed",
    text: "Thank you. We are sending you a confirmation by email.",
    action: "View order",
    href: "/dashboard/orders"
  },
  refunding: {
    heading: "We couldn’t complete your order",
    text: "We are returning your payment in full, and will email you when the refund has been sent.",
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
  const isChecking = view === "processing";
  const Icon = isChecking ? RefreshCw : view === "ordered" ? CheckCircle : AlertCircle;

  if (isSessionUnknown) {
    return (
      <main className="min-h-screen bg-stone-50 text-stone-900">
        <MarketplaceHeader active="checkout" />
        <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
          <SessionRetryCard lead="Your payment is safe." title="We couldn’t check your order" />
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-50 text-stone-900">
      <MarketplaceHeader active="checkout" />

      <section className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-3xl place-items-center px-4 py-12 sm:px-6 lg:px-8">
        <div className="w-full rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm sm:p-10">
          <div aria-live="polite">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <Icon className={`h-9 w-9 ${isChecking ? "animate-spin motion-reduce:animate-none" : ""}`} />
            </div>
            <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-stone-950">{heading}</h1>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-stone-500">{text}</p>
            {order ? <p className="mt-4 text-sm font-bold text-stone-700">Order {order.orderNumber}</p> : null}
          </div>
          <div className="mt-7 grid gap-3 sm:grid-cols-2">
            <Link className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-sm font-extrabold text-white transition hover:bg-emerald-700" href={order ? `/dashboard/orders/${order.id}` : href}>
              {action}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link className="inline-flex h-12 items-center justify-center rounded-2xl border border-stone-200 bg-white px-5 text-sm font-extrabold text-stone-800 transition hover:border-stone-300" href="/products">
              Keep shopping
            </Link>
          </div>
        </div>
      </section>
    </main>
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
