"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { CART_UPDATED_EVENT, getCartCount } from "@/lib/cart";
import { hasCart } from "@/lib/cart-owner";

export function useCartCount() {
  const { accessToken, isLoading, isSessionUnknown } = useAuth();
  const isKnown = !isLoading && !isSessionUnknown;
  const [count, setCount] = useState(0);

  useEffect(() => {
    let stopped = false;
    const update = (event: Event) => setCount((event as CustomEvent<number>).detail);

    if (isKnown && hasCart(accessToken)) {
      getCartCount(accessToken)
        .then(({ totalQuantity }) => {
          if (!stopped) {
            setCount(totalQuantity);
          }
        })
        // The cart itself reports problems. The header only leaves the number out.
        .catch(() => undefined);
    } else {
      setCount(0);
    }

    window.addEventListener(CART_UPDATED_EVENT, update);

    return () => {
      stopped = true;
      window.removeEventListener(CART_UPDATED_EVENT, update);
    };
  }, [accessToken, isKnown]);

  return count;
}
