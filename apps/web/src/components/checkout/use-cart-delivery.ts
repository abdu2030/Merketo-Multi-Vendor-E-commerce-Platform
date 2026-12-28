"use client";

import { useEffect, useState } from "react";
import type { CartSummary } from "@/lib/cart";
import { type CartDelivery, getCartDelivery } from "@/lib/delivery";

type Answer = { cart: CartSummary; country: string; delivery: CartDelivery | null };

/**
 * What delivery of this cart to a country costs. Asks again when either changes, and until the new answer is
 * here `isChecking` is true and `delivery` still holds the old one, so that totals don't jump to nothing and back.
 */
export function useCartDelivery(accessToken: string | null, cart: CartSummary | null, country: string | null) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [tries, setTries] = useState(0);
  const isCurrent = Boolean(answer && answer.cart === cart && answer.country === country);

  useEffect(() => {
    if (!cart?.items.length || !country) {
      return;
    }

    let isWanted = true;
    const keep = (delivery: CartDelivery | null) => {
      if (isWanted) {
        setAnswer({ cart, country, delivery });
      }
    };

    getCartDelivery(accessToken, country).then(keep, () => keep(null));

    return () => {
      isWanted = false;
    };
  }, [accessToken, cart, country, tries]);

  return {
    delivery: answer?.delivery ?? null,
    hasFailed: isCurrent && !answer?.delivery,
    isChecking: !isCurrent,
    tryAgain: () => {
      setAnswer(null);
      setTries((count) => count + 1);
    }
  };
}
