"use client";

import { useEffect } from "react";

/** Asks before someone closes the page, or follows a link, with changes that aren't saved. */
export function useLeaveWarning(isActive: boolean) {
  useEffect(() => {
    if (!isActive) {
      return;
    }

    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]:not([href^='#'])") : null;

      if (link && !window.confirm("Leave without saving your changes?")) {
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
  }, [isActive]);
}
