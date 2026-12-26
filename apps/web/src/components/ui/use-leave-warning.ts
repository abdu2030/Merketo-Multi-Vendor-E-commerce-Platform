"use client";

import { useEffect } from "react";

/**
 * Asks before someone closes the page, or follows a link, with changes that aren't saved.
 * A page that goes on saving after a link was followed only has to ask when it is closed.
 */
export function useLeaveWarning(isActive: boolean, { isLinkSafe = false, question = "Leave without saving your changes?" } = {}) {
  useEffect(() => {
    if (!isActive) {
      return;
    }

    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]:not([href^='#'])") : null;

      if (link && !isLinkSafe && !window.confirm(question)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onLeave);
    document.addEventListener("click", onClick, true);

    return () => {
      window.removeEventListener("beforeunload", onLeave);
      document.removeEventListener("click", onClick, true);
    };
  }, [isActive, isLinkSafe, question]);
}
