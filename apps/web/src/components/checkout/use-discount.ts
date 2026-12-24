"use client";

import { useEffect, useState } from "react";
import type { CartSummary } from "@/lib/cart";
import { keepDiscountCode, readDiscountCode } from "@/lib/checkout";
import { type CartDiscount, getCartDiscount, tidyCode } from "@/lib/discounts";
import { messageFrom } from "@/lib/format";

type Answer = { cart: CartSummary; code: string; country: string | null; discount: CartDiscount | null; problem: string };

/** The discount code that someone typed, and what it takes off. Looks again whenever the cart or the country changes. */
export function useDiscount(accessToken: string | null, cart: CartSummary | null, country: string | null) {
  const [typed, setTyped] = useState("");
  /** The one they asked for. Empty when there is none. */
  const [code, setCode] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [tries, setTries] = useState(0);
  const isCurrent = Boolean(answer && answer.cart === cart && answer.code === code && answer.country === country);

  useEffect(() => {
    const kept = readDiscountCode();

    setTyped(kept);
    setCode(kept);
  }, []);

  useEffect(() => {
    if (!cart?.items.length || !code) {
      return;
    }

    let isWanted = true;
    const keep = (discount: CartDiscount | null, problem = "") => {
      if (isWanted) {
        keepDiscountCode(discount ? code : "");
        setAnswer({ cart, code, country, discount, problem });
      }
    };

    getCartDiscount(accessToken, code, country).then(keep, (caught) =>
      keep(null, messageFrom(caught, "We couldn’t check this code. Please try again."))
    );

    return () => {
      isWanted = false;
    };
  }, [accessToken, cart, code, country, tries]);

  return {
    /** Stays while we look again, so that the total doesn't jump up and down. */
    applied: code && answer?.code === code ? answer.discount : null,
    apply: () => {
      setAnswer(null);
      setCode(tidyCode(typed));
      setTries((count) => count + 1);
    },
    change: setTyped,
    isChecking: Boolean(code) && !isCurrent,
    /** Something is typed that nobody has looked up yet. */
    isUntried: Boolean(tidyCode(typed)) && tidyCode(typed) !== code,
    problem: isCurrent && tidyCode(typed) === code ? (answer?.problem ?? "") : "",
    remove: () => {
      keepDiscountCode("");
      setTyped("");
      setCode("");
    },
    typed
  };
}
