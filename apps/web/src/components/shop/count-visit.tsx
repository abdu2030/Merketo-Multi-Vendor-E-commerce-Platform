"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { apiRequest } from "@/lib/api";

/** Counts that someone came to the shop, and from which site. It keeps nothing in the browser, and sends nothing that tells who it is. */
export function CountVisit() {
  const { isLoading, isSessionUnknown, user } = useAuth();
  const isDone = useRef(false);

  useEffect(() => {
    // Until it is known who this is, it can be someone who works here.
    if (isLoading || isSessionUnknown || isDone.current) {
      return;
    }

    isDone.current = true;

    if (user?.role === "ADMIN" || user?.role === "SUPPORT" || !isNewVisit()) {
      return;
    }

    // Some browsers prepare a page before anyone opens it.
    if ((document as { prerendering?: boolean }).prerendering) {
      document.addEventListener("prerenderingchange", countVisit, { once: true });
    } else {
      countVisit();
    }
  }, [isLoading, isSessionUnknown, user]);

  return null;
}

/** Without cookies, because those could tell who it is. It doesn't matter to the visitor whether this works. */
function countVisit() {
  apiRequest("/visits", { body: JSON.stringify({ from: comesFrom() }), credentials: "omit", method: "POST" }).catch(() => undefined);
}

/** A reload, the back button, and the way back from the payment page or another page of ours are the same visit. */
function isNewVisit() {
  const [arrival] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  const asksNotTo = navigator.doNotTrack === "1" || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl;
  const isShopping = !/^\/(checkout|dashboard)(\/|$)/.test(location.pathname);

  return arrival?.type === "navigate" && comesFrom() !== location.hostname && isShopping && !asksNotTo && !navigator.webdriver;
}

function comesFrom() {
  try {
    return new URL(document.referrer).hostname;
  } catch {
    return undefined;
  }
}
