"use client";

import { ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";

const PAUSE_MS = 100;
const nothing = () => () => undefined;

/**
 * Put this inside a `role="status"` that arrives together with its words.
 * Screen readers only speak what changes in a place they already know, so the words follow a moment later.
 * They hear nothing from a page behind a window either, so the words wait until that is closed.
 */
export function Spoken({ children }: { children: ReactNode }) {
  // What was on the page from the start isn't news.
  const [isShown, setIsShown] = useState(useSyncExternalStore(nothing, () => false, () => true));
  const words = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (isShown) {
      return;
    }

    const wait = setInterval(() => {
      const dialog = [...document.querySelectorAll("dialog:modal")].at(-1);

      if (!dialog || dialog.contains(words.current)) {
        setIsShown(true);
      }
    }, PAUSE_MS);

    return () => clearInterval(wait);
  }, [isShown]);

  return (
    <span className={isShown ? "" : "invisible"} ref={words}>
      {children}
    </span>
  );
}
