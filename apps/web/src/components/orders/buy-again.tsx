"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import type { OrderItem } from "@/components/orders/order-view";
import Link from "@/components/ui/link";
import { Notice } from "@/components/ui/states";
import { buyAgain, type MissingItem } from "@/lib/cart";
import { messageFrom } from "@/lib/format";
import type { OrderKey } from "@/lib/orders";

/** Puts everything from an order that is still for sale into the cart, and says what isn't. */
export function BuyAgain({ items, order }: { items: OrderItem[]; order: OrderKey }) {
  // Someone who is signed in gets it in their own cart, also when they opened a visitor's order.
  const { accessToken, isLoading, isSessionUnknown, retrySession } = useAuth();
  const [isAdding, setIsAdding] = useState(false);
  const [missing, setMissing] = useState<MissingItem[] | null>(null);
  const [error, setError] = useState("");
  const isNothingLeft = missing?.length === items.length && missing.every(({ available }) => !available);

  async function add() {
    setMissing(null);
    setError("");

    if (isSessionUnknown) {
      setError("We couldn’t check whether you’re signed in. Wait a minute, then try again.");
      retrySession();
      return;
    }

    setIsAdding(true);

    try {
      setMissing((await buyAgain(accessToken, order)).missing);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t put it in your cart. Please try again."));
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <>
      <button className="btn btn-outline" disabled={isAdding || isLoading} onClick={() => void add()} type="button">
        {isAdding ? "Adding..." : "Buy again"}
      </button>
      {error ? <Notice className="w-full">{error}</Notice> : null}
      {missing ? (
        <div className="w-full">
          <Notice tone={isNothingLeft ? "problem" : "good"}>
            {isNothingLeft ? (
              "You can’t buy any of this right now."
            ) : (
              <>
                {missing.length ? "What we still have is" : "It’s all"} in your cart, at today’s prices.{" "}
                <Link className="link" href="/cart">
                  Go to your cart
                </Link>
              </>
            )}
          </Notice>
          {missing.length ? (
            <ul className="mt-3 grid gap-1.5 pl-4 text-muted">
              {missing.map((one) => {
                const item = items.find(({ id }) => id === one.itemId);

                return item ? (
                  <li key={one.itemId}>
                    <WhyMissing item={item} missing={one} />
                  </li>
                ) : null;
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function WhyMissing({ item: { optionLabel, product, productTitle, quantity, store }, missing: { available, reason } }: { item: OrderItem; missing: MissingItem }) {
  const name = optionLabel ? `${productTitle} (${optionLabel})` : productTitle;

  if (reason === "GONE") {
    return <>{name} isn’t for sale any more.</>;
  }

  const page = (
    <Link className="link text-ink" href={`/products/${product.slug}`}>
      {name}
    </Link>
  );

  if (reason === "PAUSED") {
    return <>{page} has to wait, because {store.name} is taking a break.</>;
  }

  if (reason === "CHOICE") {
    return <>{page} comes in different kinds now, so choose one on its page.</>;
  }

  return reason === "FEWER" ? <>{page}: only {available} of {quantity} left.</> : <>{page} is sold out.</>;
}
