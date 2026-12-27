"use client";

import { useEffect, useRef } from "react";
import { moveTo } from "@/components/ui/move-to";

/**
 * After "Show more", the keyboard and screen readers go on with the first new thing instead of below all of them.
 * Give `list` to the element around the things, and call `expectMore` when someone presses the button.
 */
export function useFirstNew<List extends HTMLElement>(count: number) {
  const list = useRef<List>(null);
  const asked = useRef<{ button: Element | null; count: number } | null>(null);

  useEffect(() => {
    if (asked.current && count > asked.current.count) {
      const { button, count: before } = asked.current;
      const { activeElement } = document;

      asked.current = null;

      // Someone who has gone elsewhere in the meantime stays there.
      if (activeElement === document.body || activeElement === button) {
        moveTo(list.current?.children[before] as HTMLElement | undefined, { preventScroll: true });
      }
    }
  }, [count]);

  const expectMore = () => {
    asked.current = { button: document.activeElement, count };
  };

  return { expectMore, list };
}
