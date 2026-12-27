"use client";

import { useEffect } from "react";
import { moveOnTo, partsAround, PAUSE_MS } from "@/components/ui/move-to";

/**
 * A browser lets go of the keyboard when the button it is on is switched off or goes away.
 * This gives a button the keyboard back once it can be pressed again. When it is gone, the row that it was in gets it.
 */
export function KeepFocus() {
  useEffect(() => {
    let last: HTMLElement | null = null;
    let around: HTMLElement[] = [];
    let page = "";
    let wasOff = false;
    let pause: ReturnType<typeof setTimeout> | undefined;

    const remember = ({ target }: FocusEvent) => {
      clearTimeout(pause);
      last = target as HTMLElement;
      around = partsAround(last).filter((part) => part.matches("li, article"));
      page = window.location.pathname;
      wasOff = false;
    };

    const forget = ({ target }: PointerEvent) => {
      if (!last?.contains(target as Node)) {
        last = null;
      }
    };

    const watcher = new MutationObserver(() => {
      if (!last || page !== window.location.pathname) {
        last = null;
      } else if (!last.isConnected) {
        last = null;
        clearTimeout(pause);
        pause = setTimeout(() => page === window.location.pathname && moveOnTo(around.find(({ isConnected }) => isConnected)), PAUSE_MS);
      } else if (last.matches(":disabled")) {
        wasOff = true;
      } else if (wasOff) {
        wasOff = false;

        if (document.activeElement === document.body) {
          last.focus({ preventScroll: true });
        }
      }
    });

    watcher.observe(document.body, { attributeFilter: ["disabled"], childList: true, subtree: true });
    document.addEventListener("focusin", remember);
    document.addEventListener("pointerdown", forget);

    return () => {
      clearTimeout(pause);
      watcher.disconnect();
      document.removeEventListener("focusin", remember);
      document.removeEventListener("pointerdown", forget);
    };
  }, []);

  return null;
}
