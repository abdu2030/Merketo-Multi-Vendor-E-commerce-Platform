"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { CART_UPDATED_EVENT, getCartCount } from "@/lib/cart";

export function useCartCount() {
  const { accessToken } = useAuth();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!accessToken) {
      setCount(0);
      return;
    }

    let stopped = false;
    const update = (event: Event) => setCount((event as CustomEvent<number>).detail);

    getCartCount(accessToken)
      .then(({ totalQuantity }) => {
        if (!stopped) {
          setCount(totalQuantity);
        }
      })
      // The cart itself reports problems. The header only leaves the number out.
      .catch(() => undefined);
    window.addEventListener(CART_UPDATED_EVENT, update);

    return () => {
      stopped = true;
      window.removeEventListener(CART_UPDATED_EVENT, update);
    };
  }, [accessToken]);

  return count;
}
